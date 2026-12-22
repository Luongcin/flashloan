import test from "node:test";
import assert from "node:assert/strict";
import { rankProviderOpportunities } from "../dist/services/scanner/src/opportunity-optimizer.js";

const token = "0x" + "1".repeat(40);
const hash = "0x" + "a".repeat(64);
const addr = n => "0x" + n.toString(16).padStart(40, "0");
function candidate(id, deploymentId, netProfit, fee, overrides = {}) {
  const quote = {
    chainId: 1, startToken: token, amountIn: 1000n, amountOut: 1200n,
    conservativeAmountOut: 1190n, grossProfit: 200n, flashloanPremium: fee,
    gasCost: 5n, slippageAllowance: 10n, otherCosts: 0n, netProfit,
    hops: [{ pool: addr(11), tokenIn: token, tokenOut: addr(2) },
      { pool: addr(12), tokenIn: addr(2), tokenOut: token }],
    blockNumber: 10n, blockHash: hash, calculatedAt: 1000, modelVersion: "constant-product-v1"
  };
  const providerQuote = {
    deploymentId, chainId: 1, protocol: "aave_v3", asset: token, amount: 1000n,
    blockNumber: 10n, blockHash: hash, liquidity: 5000n, feeAmount: fee,
    feeModel: "pool_premium_bps", reserveActive: true, reservePaused: false,
    flashLoanEnabled: true, providerLive: true, source: "pinned_block_eth_call",
    executionEligible: false
  };
  const risk = { approved: true, reasonCodes: [], policyVersion: "risk-v1",
    evaluatedAt: 1000, providerDeploymentId: deploymentId, providerProtocol: "aave_v3" };
  return { id, quote: { ...quote, ...overrides.quote }, providerQuote: { ...providerQuote, ...overrides.providerQuote },
    risk: { ...risk, ...overrides.risk } };
}

test("ranks only comparable approved providers by highest net profit", () => {
  const result = rankProviderOpportunities([
    candidate("aave", "aave-1", 150n, 10n),
    candidate("morpho", "morpho-1", 170n, 4n),
    candidate("spark", "spark-1", 160n, 7n)
  ]);
  assert.equal(result.ranked.length, 3);
  assert.equal(result.ranked[0].id, "morpho");
  assert.equal(result.ranked[0].winner, true);
  assert.equal(result.ranked[0].rank, 1);
  assert.equal(result.ranked[1].winner, false);
  assert.equal(result.executionEnabled, false);
});

test("rejects risk-denied candidates and provider inconsistencies", () => {
  const result = rankProviderOpportunities([
    candidate("risk-denied", "aave-1", 150n, 10n, { risk: { approved: false, reasonCodes: ["STALE_DATA"] } }),
    candidate("fee-mismatch", "morpho-1", 170n, 4n, { providerQuote: { feeAmount: 9n } }),
    candidate("wrong-block", "spark-1", 160n, 7n, { providerQuote: { blockHash: "0x" + "b".repeat(64) } })
  ]);
  assert.equal(result.ranked.length, 0);
  assert.equal(result.rejected.length, 3);
  assert.ok(result.rejected.find(x => x.id === "risk-denied").reasonCodes.includes("STALE_DATA"));
  assert.ok(result.rejected.find(x => x.id === "fee-mismatch").reasonCodes.includes("PROVIDER_FEE_MISMATCH"));
  assert.ok(result.rejected.find(x => x.id === "wrong-block").reasonCodes.includes("PROVIDER_BLOCK_MISMATCH"));
});

test("does not compare different routes, amounts, or blocks as one winner", () => {
  const result = rankProviderOpportunities([
    candidate("base", "aave-1", 150n, 10n),
    candidate("different-amount", "morpho-1", 180n, 4n, { quote: { amountIn: 2000n }, providerQuote: { amount: 2000n } }),
    candidate("different-block", "spark-1", 190n, 3n, {
      quote: { blockNumber: 11n, blockHash: "0x" + "c".repeat(64) },
      providerQuote: { blockNumber: 11n, blockHash: "0x" + "c".repeat(64) }
    }),
    candidate("different-route", "maker-1", 200n, 2n, {
      quote: { hops: [{ pool: addr(21), tokenIn: token, tokenOut: addr(2) },
        { pool: addr(22), tokenIn: addr(2), tokenOut: token }] }
    })
  ]);
  assert.equal(new Set(result.ranked.map(x => x.groupKey)).size, 4);
  assert.equal(result.ranked.filter(x => x.winner).length, 4);
});

test("uses fee, gas, then stable ID as deterministic tie-breakers", () => {
  const result = rankProviderOpportunities([
    candidate("z-high-fee", "z", 150n, 9n),
    candidate("b-low-fee", "b", 150n, 4n),
    candidate("a-low-fee", "a", 150n, 4n)
  ]);
  assert.deepEqual(result.ranked.map(x => x.id), ["a-low-fee", "b-low-fee", "z-high-fee"]);
});

test("rejects non-positive net profit and duplicate candidate IDs", () => {
  const result = rankProviderOpportunities([
    candidate("zero", "aave-1", 0n, 1n),
    candidate("dup", "morpho-1", 120n, 1n),
    candidate("dup", "spark-1", 130n, 1n)
  ]);
  assert.equal(result.ranked.length, 1);
  assert.ok(result.rejected.some(x => x.id === "zero" && x.reasonCodes.includes("NON_POSITIVE_NET_PROFIT")));
  assert.ok(result.rejected.some(x => x.id === "dup" && x.reasonCodes.includes("DUPLICATE_CANDIDATE_ID")));
});
