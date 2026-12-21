import test from "node:test";
import assert from "node:assert/strict";
import { ReadOnlyRpcClient } from "../dist/services/scanner/src/rpc-client.js";
import { probeAaveV3Market } from "../dist/services/scanner/src/aave-v3-probe.js";

const provider = "0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e";
const pool = "0x1111111111111111111111111111111111111111";
const blockHash = `0x${"a".repeat(64)}`;

function mockFetch({ chainId = "0x1", providerCode = "0x6000", poolCode = "0x6001", poolResult } = {}) {
  const calls = [];
  const fetchImpl = async (_url, init) => {
    const request = JSON.parse(init.body);
    calls.push(request);
    let result;
    if (request.method === "eth_chainId") result = chainId;
    else if (request.method === "eth_getBlockByNumber") {
      result = { number: "0x64", hash: blockHash, timestamp: "0x65" };
    } else if (request.method === "eth_getCode") {
      result = request.params[0].toLowerCase() === provider.toLowerCase() ? providerCode : poolCode;
    } else if (request.method === "eth_call") {
      result = poolResult ?? `0x${"0".repeat(24)}${pool.slice(2)}`;
    } else throw new Error(`Unexpected RPC method: ${request.method}`);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: request.id, result }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  };
  return { fetchImpl, calls };
}

test("Aave market probe pins provider, Pool pointer, and code reads to one block", async () => {
  const mock = mockFetch();
  const client = new ReadOnlyRpcClient({ url: "https://rpc.example", fetchImpl: mock.fetchImpl });
  const result = await probeAaveV3Market({
    client,
    expectedChainId: 1,
    providerAddress: provider
  });

  assert.equal(result.chainId, 1);
  assert.equal(result.providerAddress, provider);
  assert.equal(result.poolAddress.toLowerCase(), pool.toLowerCase());
  assert.equal(result.blockNumber, 100n);
  assert.equal(result.blockHash, blockHash);
  assert.equal(result.providerCodeBytes, 2);
  assert.equal(result.poolCodeBytes, 2);
  assert.equal(result.status, "contract_presence_verified");
  assert.ok(mock.calls.filter(call => call.method === "eth_getCode" || call.method === "eth_call")
    .every(call => call.params.at(-1) === "0x64"));
});

test("Aave market probe rejects chain mismatch and missing contract code", async () => {
  const wrongChain = mockFetch({ chainId: "0xa4b1" });
  await assert.rejects(
    () => probeAaveV3Market({
      client: new ReadOnlyRpcClient({ url: "https://rpc.example", fetchImpl: wrongChain.fetchImpl }),
      expectedChainId: 1,
      providerAddress: provider
    }),
    /chain mismatch/
  );

  const noProviderCode = mockFetch({ providerCode: "0x" });
  await assert.rejects(
    () => probeAaveV3Market({
      client: new ReadOnlyRpcClient({ url: "https://rpc.example", fetchImpl: noProviderCode.fetchImpl }),
      expectedChainId: 1,
      providerAddress: provider
    }),
    /has no code/
  );

  const noPoolCode = mockFetch({ poolCode: "0x" });
  await assert.rejects(
    () => probeAaveV3Market({
      client: new ReadOnlyRpcClient({ url: "https://rpc.example", fetchImpl: noPoolCode.fetchImpl }),
      expectedChainId: 1,
      providerAddress: provider
    }),
    /target has no code/
  );
});

test("Aave market probe rejects malformed Pool return data", async () => {
  const mock = mockFetch({ poolResult: "0x1234" });
  await assert.rejects(
    () => probeAaveV3Market({
      client: new ReadOnlyRpcClient({ url: "https://rpc.example", fetchImpl: mock.fetchImpl }),
      expectedChainId: 1,
      providerAddress: provider
    }),
    /malformed ABI/
  );
});
