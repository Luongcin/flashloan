import test from "node:test";
import assert from "node:assert/strict";
import { optimizeLoanSource } from "../dist/packages/flashloan/src/loan-optimizer.js";

const ASSET = "0x0000000000000000000000000000000000000001";
const HASH = "0x"+"a".repeat(64);
const providers = [
  { id:"aave", chainId:1, protocol:"aave_v3", providerAddress:"0x0000000000000000000000000000000000000011", supportedAssets:[ASSET], feeBps:5, feeSource:"verified-config", interfaceVersion:"v1", enabled:true },
  { id:"balancer", chainId:1, protocol:"balancer_v2", providerAddress:"0x0000000000000000000000000000000000000022", supportedAssets:[ASSET], feeBps:0, feeSource:"verified-config", interfaceVersion:"v1", enabled:true },
  { id:"disabled", chainId:1, protocol:"operator_defined", providerAddress:"0x0000000000000000000000000000000000000033", supportedAssets:[ASSET], feeBps:1, feeSource:"verified-config", interfaceVersion:"v1", enabled:false }
];
const observation = (providerId, feeBps, liquidity=2_000_000n) => ({
  providerId, chainId:1, asset:ASSET, availableLiquidity:liquidity, feeBps,
  blockNumber:100n, blockHash:HASH, observedAt:9_900, source:"pinned-read"
});
const request = { chainId:1, asset:ASSET, amount:1_000_000n, grossStrategyProfit:20_000n,
  gasCost:1_000n, referenceBlockNumber:100n, referenceBlockHash:HASH, now:10_000, maxObservationAgeMs:500 };

test("selects the lowest-cost eligible lender by net profit", () => {
  const result = optimizeLoanSource(providers, [observation("aave",5), observation("balancer",0)], request);
  assert.equal(result.selected?.providerId, "balancer");
  assert.equal(result.selected?.netProfit, 19_000n);
});
test("rejects pools with insufficient liquidity and stale or different-block observations", () => {
  const result = optimizeLoanSource(providers, [
    observation("aave",5,999_999n),
    { ...observation("balancer",0), observedAt:1 }
  ], request);
  assert.equal(result.selected, null);
  assert.ok(result.rejected.some(x => x.reason === "INSUFFICIENT_LIQUIDITY"));
  assert.ok(result.rejected.some(x => x.reason === "OBSERVATION_STALE_OR_INVALID"));
});
test("rejects fee disagreement, duplicate observations and disabled providers", () => {
  const result = optimizeLoanSource(providers, [
    observation("aave",4), observation("balancer",0), observation("balancer",0),
    observation("disabled",1)
  ], request);
  assert.ok(result.rejected.some(x => x.reason === "FEE_SOURCE_DISAGREEMENT"));
  assert.ok(result.rejected.some(x => x.reason === "OBSERVATION_AMBIGUOUS"));
  assert.ok(result.rejected.some(x => x.reason === "PROVIDER_DISABLED"));
});
test("does not select a lender when all net outcomes are non-positive", () => {
  const result = optimizeLoanSource(providers.slice(0,2), [
    observation("aave",5), observation("balancer",0)
  ], { ...request, grossStrategyProfit:500n });
  assert.equal(result.selected, null);
});

test("uses exact live fee amount for Uniswap V2 repayment instead of bps premium", () => {
  const amm = {
    id:"uniswap-pair", chainId:1, protocol:"uniswap_v2_flash_swap",
    providerAddress:"0x0000000000000000000000000000000000000044",
    supportedAssets:[ASSET], feeBps:30, feeModel:"amm_repayment_formula",
    feeSource:"pair-invariant-config", interfaceVersion:"uniswap-v2-pair-v1", enabled:true
  };
  const exactFee = 3_010n;
  const result = optimizeLoanSource([amm], [{
    ...observation("uniswap-pair", undefined),
    feeAmount:exactFee, feeBps:undefined, source:"pinned-pair-repayment-quote"
  }], request);
  assert.equal(result.selected?.feeCost, exactFee);
  assert.equal(result.selected?.netProfit, 15_990n);
});

test("rejects AMM and ERC-3156 options without exact live fee quote", () => {
  const amm = {
    id:"uniswap-pair", chainId:1, protocol:"uniswap_v2_flash_swap",
    providerAddress:"0x0000000000000000000000000000000000000044",
    supportedAssets:[ASSET], feeBps:30, feeModel:"amm_repayment_formula",
    feeSource:"pair-config", interfaceVersion:"pair-v1", enabled:true
  };
  const result = optimizeLoanSource([amm], [observation("uniswap-pair",30)], request);
  assert.equal(result.selected, null);
  assert.ok(result.rejected.some(x => x.reason === "EXACT_LIVE_FEE_QUOTE_REQUIRED"));
});
