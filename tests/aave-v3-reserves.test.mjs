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
const config = ({ active = true, frozen = false, paused = false, flashloan = true } = {}) =>
  (active ? 1n << 56n : 0n) |
  (frozen ? 1n << 57n : 0n) |
  (paused ? 1n << 60n : 0n) |
  (flashloan ? 1n << 63n : 0n);

function mockFetch({ assets = [assetA, assetB], premium = 5n, balances = [1000n, 0n],
  configurations = [config(), config()], malformedReserves, malformedConfiguration } = {}) {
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
    } else if (data.startsWith("0xc44b11f7")) {
      if (malformedConfiguration) result = malformedConfiguration;
      else {
        const asset = "0x" + data.slice(-40);
        const index = assets.findIndex(a => a.toLowerCase() === asset.toLowerCase());
        result = `0x${uint(configurations[index] ?? 0n)}`;
      }
    } else throw new Error("Unexpected eth_call " + data);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: req.id, result }), { status: 200 });
  };
  return { fetchImpl, calls };
}

test("reads Aave reserve configuration, premium and liquidity at one pinned block", async () => {
  const mock = mockFetch();
  const result = await readAaveV3Reserves({
    client: new ReadOnlyRpcClient({ url: "https://rpc.example", fetchImpl: mock.fetchImpl }),
    poolAddress: pool, blockNumber: 42n, blockHash: hash
  });
  assert.equal(result.flashloanPremiumBps, 5n);
  assert.deepEqual(result.reserves.map(r => r.poolUnderlyingBalance), [1000n, 0n]);
  assert.equal(result.reserves[0].flashloanEnabled, true);
  assert.equal(result.reserves[0].eligibility, "preflight_candidate");
  assert.equal(result.reserves[1].eligibility, "not_eligible");
  assert.ok(mock.calls.every(c => c.method === "eth_call"));
});

test("fails closed for inactive, paused or flashloan-disabled reserves", async () => {
  for (const flags of [{ active: false }, { paused: true }, { flashloan: false }]) {
    const mock = mockFetch({ assets: [assetA], balances: [1000n], configurations: [config(flags)] });
    const result = await readAaveV3Reserves({
      client: new ReadOnlyRpcClient({ url: "https://rpc.example", fetchImpl: mock.fetchImpl }),
      poolAddress: pool, blockNumber: 42n, blockHash: hash
    });
    assert.equal(result.reserves[0].eligibility, "not_eligible");
  }
});

test("reports frozen separately without silently treating it as a flashloan disable flag", async () => {
  const mock = mockFetch({ assets: [assetA], balances: [1000n], configurations: [config({ frozen: true })] });
  const result = await readAaveV3Reserves({
    client: new ReadOnlyRpcClient({ url: "https://rpc.example", fetchImpl: mock.fetchImpl }),
    poolAddress: pool, blockNumber: 42n, blockHash: hash
  });
  assert.equal(result.reserves[0].frozen, true);
  assert.equal(result.reserves[0].eligibility, "preflight_candidate");
});

test("rejects malformed reserve/configuration data, duplicate assets and unreasonable premium", async () => {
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

  const badConfig = mockFetch({ assets: [assetA], balances: [100n], malformedConfiguration: "0x1234" });
  await assert.rejects(() => readAaveV3Reserves({
    client: new ReadOnlyRpcClient({ url: "https://rpc.example", fetchImpl: badConfig.fetchImpl }),
    poolAddress: pool, blockNumber: 42n, blockHash: hash
  }), /Malformed getConfiguration/);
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
