import test from "node:test";
import assert from "node:assert/strict";
import { ReadOnlyRpcClient } from "../dist/services/scanner/src/rpc-client.js";
import { readAaveV3Reserves } from "../dist/services/scanner/src/aave-v3-reserves.js";

const pool = "0x1111111111111111111111111111111111111111";
const assetA = "0x2222222222222222222222222222222222222222";
const assetB = "0x3333333333333333333333333333333333333333";
const hash = `0x${"b".repeat(64)}`;
const uint = value => BigInt(value).toString(16).padStart(64, "0");
const addr = value => value.slice(2).toLowerCase().padStart(64, "0");
const reservesResult = (...assets) => `0x${uint(32)}${uint(assets.length)}${assets.map(addr).join("")}`;

function mockFetch({ assets = [assetA, assetB], premium = 5n, balances = [1000n, 0n], malformedReserves } = {}) {
  const calls = [];
  const fetchImpl = async (_url, init) => {
    const req = JSON.parse(init.body); calls.push(req);
    const [call, block] = req.params;
    const { to, data } = call;
    assert.equal(block, "0x2a");
    let result;
    if (data === "0xd1946dbc") result = malformedReserves ?? reservesResult(...assets);
    else if (data === "0x074b2e43") result = `0x${uint(premium)}`;
    else if (data.startsWith("0x70a08231")) {
      const target = "0x" + data.slice(-40);
      const index = assets.findIndex(a => a.toLowerCase() === to.toLowerCase());
      assert.equal(target.toLowerCase(), pool.toLowerCase());
      result = `0x${uint(balances[index] ?? 0n)}`;
    } else throw new Error("Unexpected eth_call " + data);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: req.id, result }), { status: 200 });
  };
  return { fetchImpl, calls };
}

test("reads Aave reserves, premium and underlying balances at one pinned block", async () => {
  const mock = mockFetch();
  const result = await readAaveV3Reserves({
    client: new ReadOnlyRpcClient({ url: "https://rpc.example", fetchImpl: mock.fetchImpl }),
    poolAddress: pool, blockNumber: 42n, blockHash: hash
  });
  assert.equal(result.flashloanPremiumBps, 5n);
  assert.deepEqual(result.reserves.map(r => r.poolUnderlyingBalance), [1000n, 0n]);
  assert.ok(result.reserves.every(r => r.flashloanEnabled === "not_checked"));
  assert.ok(mock.calls.every(c => c.method === "eth_call"));
});

test("rejects malformed reserve array, duplicate assets and unreasonable premium", async () => {
  const malformed = mockFetch({ malformedReserves: "0x1234" });
  await assert.rejects(() => readAaveV3Reserves({
    client: new ReadOnlyRpcClient({ url: "https://rpc.example", fetchImpl: malformed.fetchImpl }),
    poolAddress: pool, blockNumber: 42n, blockHash: hash
  }), /Malformed Aave getReservesList/);

  const duplicate = mockFetch({ assets: [assetA, assetA] });
  await assert.rejects(() => readAaveV3Reserves({
    client: new ReadOnlyRpcClient({ url: "https://rpc.example", fetchImpl: duplicate.fetchImpl }),
    poolAddress: pool, blockNumber: 42n, blockHash: hash
  }), /duplicate asset/);

  const excessive = mockFetch({ premium: 10001n });
  await assert.rejects(() => readAaveV3Reserves({
    client: new ReadOnlyRpcClient({ url: "https://rpc.example", fetchImpl: excessive.fetchImpl }),
    poolAddress: pool, blockNumber: 42n, blockHash: hash
  }), /sanity bound/);
});

test("rejects reserve arrays exceeding the supported maximum", async () => {
  const many = Array.from({ length: 129 }, (_, i) =>
    "0x" + (BigInt(i + 1)).toString(16).padStart(40, "0"));
  const mock = mockFetch({ assets: many });
  await assert.rejects(() => readAaveV3Reserves({
    client: new ReadOnlyRpcClient({ url: "https://rpc.example", fetchImpl: mock.fetchImpl }),
    poolAddress: pool, blockNumber: 42n, blockHash: hash
  }), /exceeds safety limit/);
});
