import test from "node:test";
import assert from "node:assert/strict";
import { probeConfiguredChains } from "../dist/services/scanner/src/multi-chain-coordinator.js";

const env = {
  ETHEREUM_RPC_URL: "https://rpc.example/eth",
  ARBITRUM_RPC_URL: "https://rpc.example/arb",
  BASE_RPC_URL: "https://rpc.example/base",
  BNB_CHAIN_RPC_URL: "https://rpc.example/bnb",
  POLYGON_RPC_URL: "https://rpc.example/polygon",
  OPTIMISM_RPC_URL: "https://rpc.example/op",
  AVALANCHE_RPC_URL: "https://rpc.example/avax"
};
const hash = "0x" + "a".repeat(64);

test("probes configured networks independently and returns pinned block identity", async () => {
  const result = await probeConfiguredChains({
    env, concurrency: 2, now: () => 1234,
    createClient: (_url, chainId) => ({
      getChainId: async () => chainId,
      getBlockNumber: async () => 99n,
      getBlockByNumber: async (block) => ({ number: block, hash, timestamp: 1000n })
    })
  });
  assert.equal(result.length, 7);
  assert.ok(result.every((item) => item.status === "connected"));
  assert.ok(result.every((item) => item.blockNumber === 99n && item.blockHash === hash));
});

test("one broken RPC does not stop other chains from being probed", async () => {
  const result = await probeConfiguredChains({
    env, concurrency: 3,
    createClient: (_url, chainId) => ({
      getChainId: async () => {
        if (chainId === 42161) throw new Error("network failure");
        return chainId;
      },
      getBlockNumber: async () => 100n,
      getBlockByNumber: async (block) => ({ number: block, hash, timestamp: 1000n })
    })
  });
  assert.equal(result.find((item) => item.chainId === 42161)?.status, "unavailable");
  assert.equal(result.find((item) => item.chainId === 1)?.status, "connected");
});

test("detects an RPC serving the wrong chain and does not leak its URL", async () => {
  const result = await probeConfiguredChains({
    env, concurrency: 1,
    createClient: (_url, chainId) => ({
      getChainId: async () => chainId === 1 ? 8453 : chainId,
      getBlockNumber: async () => 1n,
      getBlockByNumber: async (block) => ({ number: block, hash, timestamp: 1n })
    })
  });
  const ethereum = result.find((item) => item.chainId === 1);
  assert.equal(ethereum?.status, "chain_mismatch");
  assert.equal(JSON.stringify(ethereum).includes("rpc.example"), false);
});

test("missing RPC is reported without attempting network access", async () => {
  const result = await probeConfiguredChains({
    env: {},
    createClient: () => { throw new Error("must not be called"); }
  });
  assert.ok(result.every((item) => item.status === "rpc_not_configured"));
});

test("malformed pinned block header fails closed", async () => {
  const result = await probeConfiguredChains({
    env, concurrency: 2,
    createClient: (_url, chainId) => ({
      getChainId: async () => chainId,
      getBlockNumber: async () => 2n,
      getBlockByNumber: async () => ({ number: 1n, hash: "0x1234", timestamp: 0n })
    })
  });
  assert.ok(result.every((item) => item.status === "invalid_block"));
});

test("invalid concurrency is rejected", async () => {
  await assert.rejects(
    probeConfiguredChains({ env, concurrency: 0 }),
    RangeError
  );
});
