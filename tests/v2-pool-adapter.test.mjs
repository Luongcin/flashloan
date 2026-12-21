import test from "node:test";
import assert from "node:assert/strict";
import { ReadOnlyRpcClient, RpcRequestError } from "../dist/services/scanner/src/rpc-client.js";
import { readV2PoolSnapshot } from "../dist/services/scanner/src/v2-pool-adapter.js";

function fakeFetch(handler) { return async (_url, init) => { const req = JSON.parse(init.body); const body = handler(req); return new Response(JSON.stringify({ jsonrpc: "2.0", id: req.id, ...body }), { status: 200, headers: { "content-type": "application/json" } }); }; }
const addr = (digit) => `0x${digit.repeat(40)}`;
const word = (n) => BigInt(n).toString(16).padStart(64, "0");

test("eth_call validates target and calldata and pins block tag", async () => {
  let seen;
  const client = new ReadOnlyRpcClient({ url: "https://rpc.example", fetchImpl: fakeFetch((req) => { seen = req; return { result: "0x1234" }; }) });
  assert.equal(await client.ethCall(addr("1"), "0x0902f1ac", 99n), "0x1234");
  assert.equal(seen.method, "eth_call");
  assert.equal(seen.params[1], "0x63");
  await assert.rejects(() => client.ethCall("0x1234", "0x"), TypeError);
  await assert.rejects(() => client.ethCall(addr("1"), "0x1"), TypeError);
});

test("V2 adapter reads tokens and reserves from one block and attaches live provenance", async () => {
  const calls = [];
  const token0 = addr("a"), token1 = addr("b");
  const client = new ReadOnlyRpcClient({ url: "https://rpc.example", fetchImpl: fakeFetch((req) => {
    if (req.method === "eth_getBlockByNumber") return { result: { number: "0x64", hash: `0x${"c".repeat(64)}`, timestamp: "0x65" } };
    calls.push(req);
    const selector = req.params[0].data;
    if (selector === "0x0dfe1681") return { result: `0x${"0".repeat(24)}${token0.slice(2)}` };
    if (selector === "0xd21220a7") return { result: `0x${"0".repeat(24)}${token1.slice(2)}` };
    return { result: `0x${word(123)}${word(456)}${word(789)}` };
  }) });
  const snapshot = await readV2PoolSnapshot({ client, chainId: 8453, pool: addr("d"), source: "test-rpc", now: () => 100_000 });
  assert.equal(snapshot.reserve0, 123n); assert.equal(snapshot.reserve1, 456n);
  assert.equal(snapshot.token0.toLowerCase(), token0.toLowerCase());
  assert.equal(snapshot.token1.toLowerCase(), token1.toLowerCase());
  assert.equal(snapshot.provenance.mode, "live");
  assert.equal(snapshot.blockNumber, 100n);
  assert.equal(calls.length, 3);
  assert.ok(calls.every((call) => call.params[1] === "0x64"));
});

test("V2 adapter rejects malformed reserve ABI", async () => {
  const client = new ReadOnlyRpcClient({ url: "https://rpc.example", fetchImpl: fakeFetch((req) => req.method === "eth_getBlockByNumber"
    ? { result: { number: "0x1", hash: `0x${"c".repeat(64)}`, timestamp: "0x1" } }
    : { result: "0x12" }) });
  await assert.rejects(() => readV2PoolSnapshot({ client, chainId: 1, pool: addr("d"), source: "test", now: () => 2_000 }), /Malformed ABI/);
});
