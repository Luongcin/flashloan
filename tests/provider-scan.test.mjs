import test from "node:test";
import assert from "node:assert/strict";
import { scanSelectedProviderQuotes } from "../dist/services/scanner/src/main.js";

const ASSET = "0x00000000000000000000000000000000000000a1";
const TOKEN_BALANCE = 5_000_000n;
const TOKEN_WORD = TOKEN_BALANCE.toString(16).padStart(64, "0");

test("website provider selection drives a live read-only scan and reports unregistered sources", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    if (String(url).startsWith("http://127.0.0.1:4173/")) {
      assert.equal(init.method, "GET");
      assert.equal(init.headers.authorization, `Bearer ${"t".repeat(48)}`);
      return {
        ok: true,
        json: async () => ({
          mode: "manual",
          selectedIds: ["morpho_blue", "uniswap_v2_flash_swap", "erc3156_generic"]
        })
      };
    }
    const req = JSON.parse(init.body);
    calls.push(req.method);
    let result;
    if (req.method === "eth_chainId") result = "0x1";
    else if (req.method === "eth_blockNumber") result = "0x777";
    else if (req.method === "eth_getBlockByNumber") result = { number: req.params[0], hash: "0x" + "c".repeat(64), timestamp: "0x65000000" };
    else if (req.method === "eth_getCode") result = "0x60016000";
    else if (req.method === "eth_call") {
      assert.equal(req.params[0].to.toLowerCase(), ASSET.toLowerCase());
      assert.ok(req.params[0].data.startsWith("0x70a08231"));
      result = `0x${TOKEN_WORD}`;
    } else throw new Error("unexpected RPC method " + req.method);
    return { ok: true, json: async () => ({ jsonrpc: "2.0", id: req.id, result }) };
  };

  const result = await scanSelectedProviderQuotes({
    chainId: 1,
    asset: ASSET,
    amount: 100_000n,
    env: {
      ETHEREUM_RPC_URL: "https://rpc.example.invalid",
      FLASHLOAN_CONTROL_PLANE_URL: "http://127.0.0.1:4173",
      SCANNER_CONTROL_TOKEN: "t".repeat(48)
    },
    fetchImpl
  });

  assert.deepEqual(result.selectedIds, ["morpho_blue", "uniswap_v2_flash_swap", "erc3156_generic"]);
  assert.equal(result.quotes.length, 2);
  assert.equal(result.quotes.find(x => x.protocol === "morpho_blue")?.status, "quoted");
  assert.equal(result.quotes.find(x => x.protocol === "morpho_blue")?.quote.liquidity, TOKEN_BALANCE);
  assert.equal(result.quotes.find(x => x.protocol === "uniswap_v2_flash_swap")?.status, "not_applicable");
  assert.deepEqual(result.selectedProtocolsWithoutDeployment, ["erc3156_generic"]);
  assert.equal(result.executionEnabled, false);
  assert.ok(calls.includes("eth_call"));
});

test("scanner rejects missing RPC configuration before trying to query provider selection", async () => {
  await assert.rejects(scanSelectedProviderQuotes({
    chainId: 1,
    asset: ASSET,
    amount: 1n,
    env: {},
    fetchImpl: async () => { throw new Error("should not fetch"); }
  }), /RPC is not configured/);
});
