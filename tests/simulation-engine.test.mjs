import test from "node:test";
import assert from "node:assert/strict";
import { ReadOnlyRpcClient } from "../dist/services/scanner/src/rpc-client.js";
import { simulatePinnedCall } from "../dist/services/scanner/src/simulation-engine.js";

const HASH = "0x" + "d".repeat(64);
const request = {
  chainId: 1,
  from: "0x0000000000000000000000000000000000000001",
  to: "0x0000000000000000000000000000000000000002",
  data: "0x12345678",
  blockNumber: 77n,
  value: 0n
};
function rpcFetch({ chain = "0x1", callError = false, estimateError = false, changeHash = false } = {}) {
  let blockReads = 0;
  return async (_url, init) => {
    const req = JSON.parse(init.body);
    let result;
    let error;
    if (req.method === "eth_chainId") result = chain;
    else if (req.method === "eth_getBlockByNumber") {
      blockReads++;
      result = { number: "0x4d", hash: changeHash && blockReads > 1 ? "0x" + "e".repeat(64) : HASH, timestamp: "0x67500000" };
    } else if (req.method === "eth_call") {
      if (callError) error = { code: 3, message: "execution reverted" };
      else result = "0xabcdef";
    } else if (req.method === "eth_estimateGas") {
      if (estimateError) error = { code: -32000, message: "gas required exceeds allowance" };
      else result = "0x5208";
    } else throw new Error("Unexpected RPC method " + req.method);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: req.id, ...(error ? { error } : { result }) }), {
      status: 200, headers: { "content-type": "application/json" }
    });
  };
}

test("simulation succeeds only after pinned eth_call, gas estimate and hash recheck", async () => {
  const rpc = new ReadOnlyRpcClient({ url: "https://rpc.example", fetchImpl: rpcFetch() });
  const result = await simulatePinnedCall({ request, rpc, now: () => 1_800_000_000_000 });
  assert.equal(result.status, "simulated");
  assert.equal(result.blockNumber, 77n);
  assert.equal(result.blockHash, HASH);
  assert.equal(result.returnData, "0xabcdef");
  assert.equal(result.estimatedGas, 21_000n);
  assert.equal(result.mode, "pinned_eth_call");
  assert.equal(result.executionEnabled, false);
});

test("simulation rejects reverted calls and failed gas estimates", async () => {
  const reverted = new ReadOnlyRpcClient({
    url: "https://rpc.example", fetchImpl: rpcFetch({ callError: true })
  });
  const callResult = await simulatePinnedCall({ request, rpc: reverted });
  assert.equal(callResult.status, "rejected");
  assert.deepEqual(callResult.reasonCodes, ["SIMULATION_CALL_REVERTED"]);

  const estimateFailed = new ReadOnlyRpcClient({
    url: "https://rpc.example", fetchImpl: rpcFetch({ estimateError: true })
  });
  const estimateResult = await simulatePinnedCall({ request, rpc: estimateFailed });
  assert.equal(estimateResult.status, "rejected");
  assert.deepEqual(estimateResult.reasonCodes, ["SIMULATION_GAS_ESTIMATE_FAILED"]);
});

test("simulation rejects chain mismatch and block hash changes", async () => {
  const wrongChain = new ReadOnlyRpcClient({
    url: "https://rpc.example", fetchImpl: rpcFetch({ chain: "0x2105" })
  });
  const chainResult = await simulatePinnedCall({ request, rpc: wrongChain });
  assert.equal(chainResult.status, "rejected");
  assert.deepEqual(chainResult.reasonCodes, ["SIMULATION_CHAIN_MISMATCH"]);

  const reorg = new ReadOnlyRpcClient({
    url: "https://rpc.example", fetchImpl: rpcFetch({ changeHash: true })
  });
  const reorgResult = await simulatePinnedCall({ request, rpc: reorg });
  assert.equal(reorgResult.status, "rejected");
  assert.deepEqual(reorgResult.reasonCodes, ["SIMULATION_BLOCK_HASH_CHANGED"]);
});

test("simulation validates calldata and numeric request values", async () => {
  const rpc = new ReadOnlyRpcClient({ url: "https://rpc.example", fetchImpl: rpcFetch() });
  await assert.rejects(() => simulatePinnedCall({ request: { ...request, data: "0xabc" }, rpc }), TypeError);
  await assert.rejects(() => simulatePinnedCall({ request: { ...request, value: -1n }, rpc }), /non-negative/);
});
