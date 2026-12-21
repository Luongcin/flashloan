import test from "node:test";
import assert from "node:assert/strict";
import { calculateNetProfit, isUsableLiveProvenance } from "../dist/packages/domain/src/index.js";
import { CHAIN_REGISTRY, getChainDefinition, resolveConfiguredRpc } from "../dist/packages/chains/src/registry.js";

test("net profit subtracts every declared cost in integer units", () => {
  assert.equal(calculateNetProfit({
    grossProfit: 1_000_000n,
    flashloanPremium: 10_000n,
    dexFees: 20_000n,
    gasCost: 30_000n,
    slippageAllowance: 40_000n,
    otherCosts: 5_000n
  }), 895_000n);
});

test("net profit can be negative when costs exceed gross profit", () => {
  assert.equal(calculateNetProfit({
    grossProfit: 100n,
    flashloanPremium: 20n,
    dexFees: 20n,
    gasCost: 50n,
    slippageAllowance: 20n,
    otherCosts: 10n
  }), -20n);
});

test("negative cost inputs are rejected", () => {
  assert.throws(() => calculateNetProfit({
    grossProfit: 100n,
    flashloanPremium: -1n,
    dexFees: 0n,
    gasCost: 0n,
    slippageAllowance: 0n,
    otherCosts: 0n
  }), RangeError);
});

const live = {
  chainId: 1,
  blockNumber: 20n,
  blockHash: `0x${"a".repeat(64)}`,
  observedAt: 1_000,
  retrievedAt: 1_100,
  source: "rpc:test",
  mode: "live"
};

test("live provenance is accepted only inside freshness window", () => {
  assert.equal(isUsableLiveProvenance(live, 1_500, 500), true);
  assert.equal(isUsableLiveProvenance(live, 1_601, 500), false);
});

test("fixture, malformed hash, and future timestamps fail closed", () => {
  assert.equal(isUsableLiveProvenance({ ...live, mode: "fixture" }, 1_500, 500), false);
  assert.equal(isUsableLiveProvenance({ ...live, blockHash: "0x1234" }, 1_500, 500), false);
  assert.equal(isUsableLiveProvenance({ ...live, retrievedAt: 1_700 }, 1_500, 500), false);
});

test("registry contains the seven approved initial EVM networks", () => {
  assert.equal(CHAIN_REGISTRY.length, 7);
  assert.equal(getChainDefinition(8453)?.name, "Base");
  assert.equal(getChainDefinition(999)?.name, undefined);
});

test("RPC resolution requires a configured valid HTTP(S) URL", () => {
  assert.equal(resolveConfiguredRpc(1, {}), undefined);
  assert.equal(resolveConfiguredRpc(1, { ETHEREUM_RPC_URL: "file:///tmp/rpc" }), undefined);
  assert.equal(resolveConfiguredRpc(1, { ETHEREUM_RPC_URL: "https://rpc.example" }), "https://rpc.example/");
});
