import test from "node:test";
import assert from "node:assert/strict";
import { ReadOnlyRpcClient } from "../dist/services/scanner/src/rpc-client.js";
import { readPinnedGasQuote } from "../dist/services/scanner/src/gas-oracle.js";

const blockHash = "0x" + "a".repeat(64);
function rpcFetch({ chainId = "0x1", blockNumber = "0x64", feeHistory } = {}) {
  return async (_url, init) => {
    const request = JSON.parse(init.body);
    let result;
    if (request.method === "eth_chainId") result = chainId;
    else if (request.method === "eth_getBlockByNumber") {
      result = { number: blockNumber, hash: blockHash, timestamp: "0x67500000" };
    } else if (request.method === "eth_feeHistory") {
      result = feeHistory ?? {
        oldestBlock: "0x64",
        baseFeePerGas: ["0x3b9aca00", "0x40000000"],
        gasUsedRatio: [0.5],
        reward: [["0x77359400"]]
      };
    } else throw new Error("Unexpected RPC method: " + request.method);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: request.id, result }), {
      status: 200, headers: { "content-type": "application/json" }
    });
  };
}

test("gas oracle returns EIP-1559 fees pinned to the requested block", async () => {
  const rpc = new ReadOnlyRpcClient({ url: "https://rpc.example", fetchImpl: rpcFetch() });
  const quote = await readPinnedGasQuote({ chainId: 1, blockNumber: 100n, rpc, now: () => 1_800_000_000_000 });
  assert.equal(quote.blockNumber, 100n);
  assert.equal(quote.blockHash, blockHash);
  assert.equal(quote.baseFeePerGas, 1_000_000_000n);
  assert.equal(quote.priorityFeePerGas, 2_000_000_000n);
  assert.equal(quote.maxFeePerGas, 4_000_000_000n);
  assert.equal(quote.gasPriceEstimate, 3_000_000_000n);
  assert.equal(quote.denomination, "native");
  assert.equal(quote.executionEnabled, false);
});

test("gas oracle rejects wrong chain and mismatched fee-history block", async () => {
  const wrongChain = new ReadOnlyRpcClient({
    url: "https://rpc.example", fetchImpl: rpcFetch({ chainId: "0x2105" })
  });
  await assert.rejects(() => readPinnedGasQuote({ chainId: 1, blockNumber: 100n, rpc: wrongChain }), /GAS_ORACLE_CHAIN_MISMATCH/);

  const wrongBlock = new ReadOnlyRpcClient({
    url: "https://rpc.example",
    fetchImpl: rpcFetch({ feeHistory: {
      oldestBlock: "0x63", baseFeePerGas: ["0x1", "0x1"], gasUsedRatio: [0.5], reward: [["0x1"]]
    } })
  });
  await assert.rejects(() => readPinnedGasQuote({ chainId: 1, blockNumber: 100n, rpc: wrongBlock }), /GAS_ORACLE_BLOCK_MISMATCH/);
});

test("gas oracle rejects malformed fee history instead of inventing a fee", async () => {
  const rpc = new ReadOnlyRpcClient({
    url: "https://rpc.example",
    fetchImpl: rpcFetch({ feeHistory: {
      oldestBlock: "0x64", baseFeePerGas: ["0x1"], gasUsedRatio: [0.5]
    } })
  });
  await assert.rejects(() => readPinnedGasQuote({ chainId: 1, blockNumber: 100n, rpc }), /GAS_ORACLE_MALFORMED_FEE_HISTORY/);
});
