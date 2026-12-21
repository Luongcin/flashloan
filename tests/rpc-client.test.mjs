import test from "node:test";
import assert from "node:assert/strict";
import { ReadOnlyRpcClient, RpcRequestError } from "../dist/services/scanner/src/rpc-client.js";

function fakeFetch(payload, status = 200) {
  return async (_url, init) => {
    const request = JSON.parse(init.body);
    const body = typeof payload === "function" ? payload(request) : payload;
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: request.id, ...body }), {
      status,
      headers: { "content-type": "application/json" }
    });
  };
}

test("read-only client reads chain ID and block number", async () => {
  const client = new ReadOnlyRpcClient({
    url: "https://rpc.example",
    fetchImpl: fakeFetch({ result: "0x2105" })
  });
  assert.equal(await client.getChainId(), 8453);
  const blocks = new ReadOnlyRpcClient({
    url: "https://rpc.example",
    fetchImpl: fakeFetch({ result: "0x1234" })
  });
  assert.equal(await blocks.getBlockNumber(), 0x1234n);
});

test("block response is normalized and hash validated", async () => {
  const client = new ReadOnlyRpcClient({
    url: "https://rpc.example",
    fetchImpl: fakeFetch({ result: {
      number: "0x10",
      hash: `0x${"b".repeat(64)}`,
      timestamp: "0x65"
    } })
  });
  assert.deepEqual(await client.getBlockByNumber("latest"), {
    number: 16n,
    hash: `0x${"b".repeat(64)}`,
    timestamp: 101n
  });
});

test("RPC errors and malformed envelopes fail closed", async () => {
  const rpcError = new ReadOnlyRpcClient({
    url: "https://rpc.example",
    fetchImpl: fakeFetch({ error: { code: -32601, message: "Method not found" } })
  });
  await assert.rejects(() => rpcError.getBlockNumber(), (error) =>
    error instanceof RpcRequestError && error.code === "RPC_ERROR" && error.rpcCode === -32601
  );

  const malformed = new ReadOnlyRpcClient({
    url: "https://rpc.example",
    fetchImpl: fakeFetch({ result: "not-hex" })
  });
  await assert.rejects(() => malformed.getBlockNumber(), RpcRequestError);
});

test("non-HTTP RPC URLs are rejected", () => {
  assert.throws(() => new ReadOnlyRpcClient({ url: "file:///tmp/rpc" }), TypeError);
});
