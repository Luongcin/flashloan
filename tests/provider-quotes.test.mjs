import test from "node:test";
import assert from "node:assert/strict";
import { getProviderDeployment } from "../dist/services/scanner/src/provider-deployments.js";
import { ReadOnlyRpcClient } from "../dist/services/scanner/src/rpc-client.js";
import { readLiveProviderQuote, quoteErc3156Lender, quoteMakerDssFlash, resolveUniswapV2Pair, readUniswapV2PairSnapshot } from "../dist/services/scanner/src/provider-quotes.js";

const ASSET = "0x00000000000000000000000000000000000000a1";
const ATOKEN = "0x00000000000000000000000000000000000000b2";
const POOL = "0x00000000000000000000000000000000000000c3";
const PAIR = "0x00000000000000000000000000000000000000d4";
const LENDER = "0x00000000000000000000000000000000000000e5";
const ZERO = "0x0000000000000000000000000000000000000000";
const word = n => BigInt(n).toString(16).padStart(64, "0");
const addressWord = a => a.slice(2).toLowerCase().padStart(64, "0");

function makeRpc(chainId, handler) {
  let id = 0;
  return new ReadOnlyRpcClient({
    url: "https://rpc.example.invalid",
    fetchImpl: async (_url, init) => {
      const req = JSON.parse(init.body);
      id++;
      const result = req.method === "eth_getBlockByNumber" ? { number: req.params[0], hash: "0x" + "c".repeat(64), timestamp: "0x65000000" } : await handler(req);
      return { ok: true, json: async () => ({ jsonrpc: "2.0", id: req.id, result }) };
    }
  });
}

function aaveRpc({ active = true, paused = false, flashEnabled = true, premium = 5n, liquidity = 900000n } = {}) {
  const config = (active ? 1n << 56n : 0n) | (paused ? 1n << 60n : 0n) | (flashEnabled ? 1n << 63n : 0n);
  const reserve = Array(15).fill(0n);
  reserve[0] = config;
  reserve[8] = BigInt(ATOKEN);
  const reserveData = "0x" + reserve.map(word).join("");
  return makeRpc(1, req => {
    if (req.method === "eth_blockNumber") return "0x200";
    if (req.method === "eth_chainId") return "0x1";
    if (req.method === "eth_getCode") return "0x60016000";
    if (req.method === "eth_call") {
      const { to, data } = req.params[0];
      if (to.toLowerCase() === "0x2f39d218133afab8f2b819b1066c7e434ad94e9e" || to.toLowerCase() === "0x02c3ea4e34c0cbd694d2adfa2c690eecbc1793ee") {
        assert.equal(data, "0x026b1d5f");
        return "0x" + addressWord(POOL);
      }
      if (to.toLowerCase() === POOL.toLowerCase() && data === "0x074b2e43") return "0x" + word(premium);
      if (to.toLowerCase() === POOL.toLowerCase() && data.startsWith("0x35ea6a75")) {
        assert.equal(data, "0x35ea6a75" + addressWord(ASSET));
        return reserveData;
      }
      if (to.toLowerCase() === ASSET.toLowerCase() && data === "0x70a08231" + addressWord(ATOKEN)) return "0x" + word(liquidity);
      throw new Error("unexpected eth_call " + to + " " + data);
    }
    throw new Error("unexpected rpc method " + req.method);
  });
}

test("Aave V3 reads live Pool proxy, premium, reserve flags and aToken liquidity at one block", async () => {
  const deployment = getProviderDeployment("aave-v3-1");
  assert.ok(deployment);
  const quote = await readLiveProviderQuote(deployment, ASSET, 1_000_000n, aaveRpc());
  assert.equal(quote.resolvedPool, POOL);
  assert.equal(quote.liquidityHolder, ATOKEN);
  assert.equal(quote.liquidity, 900000n);
  assert.equal(quote.feeAmount, 500n);
  assert.equal(quote.reserveActive, true);
  assert.equal(quote.reservePaused, false);
  assert.equal(quote.flashLoanEnabled, true);
  assert.equal(quote.blockNumber, 0x200n);
  assert.equal(quote.executionEligible, false);
});

test("SparkLend uses its own provider deployment and the same reserve flag/premium reader", async () => {
  const deployment = getProviderDeployment("spark-lend-1");
  assert.ok(deployment);
  const quote = await readLiveProviderQuote(deployment, ASSET, 1_000_000n, aaveRpc({ premium: 0n }));
  assert.equal(quote.protocol, "spark_lend");
  assert.equal(quote.feeAmount, 0n);
  assert.equal(quote.resolvedPool, POOL);
});

test("Aave reserve with flash loans disabled is reported, not treated as eligible", async () => {
  const deployment = getProviderDeployment("aave-v3-1");
  assert.ok(deployment);
  const quote = await readLiveProviderQuote(deployment, ASSET, 100n, aaveRpc({ flashEnabled: false }));
  assert.equal(quote.flashLoanEnabled, false);
  assert.equal(quote.executionEligible, false);
});

test("Balancer V2 reads actual Vault balance and live fixed-point fee with round-up", async () => {
  const deployment = getProviderDeployment("balancer-v2-1");
  assert.ok(deployment);
  const rpc = makeRpc(1, req => {
    if (req.method === "eth_blockNumber") return "0x300";
    if (req.method === "eth_chainId") return "0x1";
    if (req.method === "eth_getCode") return "0x6000";
    if (req.method === "eth_call") {
      const { to, data } = req.params[0];
      if (to.toLowerCase() === ASSET.toLowerCase()) return "0x" + word(2_000_000n);
      if (to.toLowerCase() === deployment.address.toLowerCase() && data === "0xd877845c") return "0x" + word(10n ** 15n);
    }
    throw new Error("unexpected request");
  });
  const quote = await readLiveProviderQuote(deployment, ASSET, 100_000n, rpc);
  assert.equal(quote.liquidity, 2_000_000n);
  assert.equal(quote.feeAmount, 100n);
});

test("Morpho Blue reads on-chain custody balance and reports zero protocol fee", async () => {
  const deployment = getProviderDeployment("morpho-blue-1");
  assert.ok(deployment);
  const rpc = makeRpc(1, req => {
    if (req.method === "eth_blockNumber") return "0x400";
    if (req.method === "eth_chainId") return "0x1";
    if (req.method === "eth_getCode") return "0x6000";
    if (req.method === "eth_call") return "0x" + word(77n);
    throw new Error("unexpected request");
  });
  const quote = await readLiveProviderQuote(deployment, ASSET, 100n, rpc);
  assert.equal(quote.liquidity, 77n);
  assert.equal(quote.feeAmount, 0n);
});

test("ERC-3156 quote uses exact lender maxFlashLoan and flashFee calls", async () => {
  const rpc = makeRpc(1, req => {
    if (req.method === "eth_blockNumber") return "0x500";
    if (req.method === "eth_chainId") return "0x1";
    if (req.method === "eth_getCode") return "0x6000";
    if (req.method === "eth_call") {
      const { to, data } = req.params[0];
      assert.equal(to.toLowerCase(), LENDER.toLowerCase());
      if (data === "0x613255ab" + addressWord(ASSET)) return "0x" + word(1_000_000n);
      if (data === "0xd9d98ce4" + addressWord(ASSET) + word(100n)) return "0x" + word(3n);
    }
    throw new Error("unexpected request");
  });
  const quote = await quoteErc3156Lender(LENDER, 1, ASSET, 100n, rpc);
  assert.equal(quote.liquidity, 1_000_000n);
  assert.equal(quote.feeAmount, 3n);
});

test("Uniswap V2 resolves pair from factory and confirms pair bytecode", async () => {
  const deployment = getProviderDeployment("uniswap-v2-factory-1");
  assert.ok(deployment);
  const tokenB = "0x00000000000000000000000000000000000000b3";
  const rpc = makeRpc(1, req => {
    if (req.method === "eth_blockNumber") return "0x600";
    if (req.method === "eth_chainId") return "0x1";
    if (req.method === "eth_getCode") return "0x60016000";
    if (req.method === "eth_call") {
      const { to, data } = req.params[0];
      assert.equal(to.toLowerCase(), deployment.address.toLowerCase());
      assert.equal(data, "0xe6a43905" + addressWord(ASSET) + addressWord(tokenB));
      return "0x" + addressWord(PAIR);
    }
    throw new Error("unexpected request");
  });
  const result = await resolveUniswapV2Pair(deployment, ASSET, tokenB, rpc);
  assert.equal(result.pair, PAIR);
  assert.equal(result.codeBytes, 4);
  assert.equal(result.executionEligible, false);
});

test("rejects RPC chain mismatch and missing lender bytecode", async () => {
  const deployment = getProviderDeployment("aave-v3-1");
  assert.ok(deployment);
  await assert.rejects(readLiveProviderQuote(deployment, ASSET, 10n, makeRpc(42161, req => req.method === "eth_blockNumber" ? "0x1" : "0xa4b1")), /chain/);
  await assert.rejects(quoteErc3156Lender(LENDER, 1, ASSET, 10n, makeRpc(1, req => {
    if (req.method === "eth_blockNumber") return "0x1";
    if (req.method === "eth_chainId") return "0x1";
    if (req.method === "eth_getCode") return "0x";
    throw new Error("should not call lender");
  })), /no bytecode/);
});


test("Uniswap V2 pair snapshot reads reserves and actual balances at the pair lookup block", async () => {
  const deployment = getProviderDeployment("uniswap-v2-factory-1");
  assert.ok(deployment);
  const tokenB = "0x00000000000000000000000000000000000000b3";
  const rpc = makeRpc(1, req => {
    if (req.method === "eth_blockNumber") return "0x700";
    if (req.method === "eth_chainId") return "0x1";
    if (req.method === "eth_getCode") return "0x60016000";
    if (req.method === "eth_call") {
      const { to, data, blockTag } = req.params[0];
      if (to.toLowerCase() === deployment.address.toLowerCase()) {
        assert.equal(data, "0xe6a43905" + addressWord(ASSET) + addressWord(tokenB));
        return "0x" + addressWord(PAIR);
      }
      if (to.toLowerCase() === PAIR.toLowerCase() && data === "0x0dfe1681") return "0x" + addressWord(ASSET);
      if (to.toLowerCase() === PAIR.toLowerCase() && data === "0xd21220a7") return "0x" + addressWord(tokenB);
      if (to.toLowerCase() === PAIR.toLowerCase() && data === "0x0902f1ac") return "0x" + word(1000n) + word(2000n) + word(0n);
      if (to.toLowerCase() === ASSET.toLowerCase() && data === "0x70a08231" + addressWord(PAIR)) return "0x" + word(999n);
      if (to.toLowerCase() === tokenB.toLowerCase() && data === "0x70a08231" + addressWord(PAIR)) return "0x" + word(2001n);
    }
    throw new Error("unexpected request");
  });
  const snapshot = await readUniswapV2PairSnapshot(deployment, ASSET, tokenB, rpc);
  assert.equal(snapshot.pair, PAIR);
  assert.equal(snapshot.reserve0, 1000n);
  assert.equal(snapshot.reserve1, 2000n);
  assert.equal(snapshot.balance0, 999n);
  assert.equal(snapshot.balance1, 2001n);
  assert.equal(snapshot.sameTokenRepaymentForAmount(1000n), 1004n);
  assert.equal(snapshot.executionEligible, false);
});


test("Maker DssFlash verifies DAI-only asset, Vat live state, max capacity and zero fee", async () => {
  const deployment = getProviderDeployment("maker-dss-flash-1");
  assert.ok(deployment);
  const DAI = "0x6b175474e89094c44da98b954eedeac495271d0f";
  const VAT = "0x0000000000000000000000000000000000000f01";
  const rpc = makeRpc(1, req => {
    if (req.method === "eth_blockNumber") return "0x800";
    if (req.method === "eth_chainId") return "0x1";
    if (req.method === "eth_getCode") return "0x60016000";
    if (req.method === "eth_call") {
      const { to, data } = req.params[0];
      if (to.toLowerCase() === deployment.address.toLowerCase() && data === "0xf4b9fa75") return "0x" + addressWord(DAI);
      if (to.toLowerCase() === deployment.address.toLowerCase() && data === "0x36569e77") return "0x" + addressWord(VAT);
      if (to.toLowerCase() === VAT.toLowerCase() && data === "0x957aa58c") return "0x" + word(1n);
      if (to.toLowerCase() === deployment.address.toLowerCase() && data === "0x613255ab" + addressWord(DAI)) return "0x" + word(1_000_000n);
      if (to.toLowerCase() === deployment.address.toLowerCase() && data === "0xd9d98ce4" + addressWord(DAI) + word(100n)) return "0x" + word(0n);
    }
    throw new Error("unexpected request");
  });
  const quote = await quoteMakerDssFlash(deployment, DAI, 100n, rpc);
  assert.equal(quote.protocol, "maker_dss_flash");
  assert.equal(quote.liquidity, 1_000_000n);
  assert.equal(quote.feeAmount, 0n);
  assert.equal(quote.providerLive, true);
  assert.equal(quote.blockNumber, 0x800n);
  assert.equal(quote.executionEligible, false);
});

test("Maker DssFlash rejects non-DAI assets and caged Vat", async () => {
  const deployment = getProviderDeployment("maker-dss-flash-1");
  assert.ok(deployment);
  const DAI = "0x6b175474e89094c44da98b954eedeac495271d0f";
  const VAT = "0x0000000000000000000000000000000000000f01";
  const makeMakerRpc = live => makeRpc(1, req => {
    if (req.method === "eth_blockNumber") return "0x801";
    if (req.method === "eth_chainId") return "0x1";
    if (req.method === "eth_getCode") return "0x6000";
    if (req.method === "eth_call") {
      const { to, data } = req.params[0];
      if (to.toLowerCase() === deployment.address.toLowerCase() && data === "0xf4b9fa75") return "0x" + addressWord(DAI);
      if (to.toLowerCase() === deployment.address.toLowerCase() && data === "0x36569e77") return "0x" + addressWord(VAT);
      if (to.toLowerCase() === VAT.toLowerCase() && data === "0x957aa58c") return "0x" + word(live ? 1n : 0n);
      if (to.toLowerCase() === deployment.address.toLowerCase() && data.startsWith("0x613255ab")) return "0x" + word(1000n);
      if (to.toLowerCase() === deployment.address.toLowerCase() && data.startsWith("0xd9d98ce4")) return "0x" + word(0n);
    }
    throw new Error("unexpected request");
  });
  await assert.rejects(quoteMakerDssFlash(deployment, ASSET, 10n, makeMakerRpc(true)), /DAI only/);
  await assert.rejects(quoteMakerDssFlash(deployment, DAI, 10n, makeMakerRpc(false)), /caged/);
});
