import test from "node:test";
import assert from "node:assert/strict";
import { evaluateProviderOpportunityCandidates } from "../dist/services/scanner/src/provider-opportunity-pipeline.js";

const a=n=>"0x"+n.toString(16).padStart(40,"0");
const token=a(1), hash="0x"+"c".repeat(64), providerAddress=a(90);
const edge=(pool,from,to,rin,rout)=>({chainId:1,pool:a(pool),tokenIn:a(from),tokenOut:a(to),
  reserveIn:BigInt(rin),reserveOut:BigInt(rout),tokenInDecimals:18,tokenOutDecimals:18,
  blockNumber:9n,blockHash:hash});
const cycle={chainId:1,startToken:token,edges:[edge(11,1,2,1_000_000,2_000_000),
  edge(12,2,1,2_000_000,1_100_000)],blockNumber:9n,blockHash:hash};
const provenance={chainId:1,blockNumber:9n,blockHash:hash,observedAt:900,retrievedAt:950,
  source:"rpc:market",mode:"live"};
const policy={version:"risk-v1",allowedChainIds:[1],minimumNetProfit:0n,maximumInputAmount:20_000n,
  maximumGasCost:100n,maximumSlippageBps:100,maximumDataAgeMs:500,maximumHops:3};
function input(id, deploymentId, fee, liquidity=500_000n) {
 const providerQuote={deploymentId,chainId:1,protocol:"aave_v3",asset:token,amount:10_000n,
  blockNumber:9n,blockHash:hash,liquidity,feeAmount:fee,feeModel:"pool_premium_bps",
  reserveActive:true,reservePaused:false,flashLoanEnabled:true,liquidityHolder:providerAddress,
  providerLive:true,source:"pinned_block_eth_call",executionEligible:false};
 return {id,cycle,amountIn:10_000n,providerQuote,poolFees:[{pool:a(11),feeBps:30},{pool:a(12),feeBps:30}],
  gasCostInStartToken:10n,slippageBps:10,provenance:[provenance],
  providerProvenance:{...provenance,source:"pinned_block_eth_call"},policy,now:1000};
}

test("runs provider pricing, risk gate, and ranking in order",()=>{
 const result=evaluateProviderOpportunityCandidates([input("aave","aave-1",8n),input("morpho","morpho-1",3n)]);
 assert.equal(result.ranked.length,2);
 assert.equal(result.ranked[0].id,"morpho");
 assert.equal(result.ranked[0].winner,true);
 assert.equal(result.pricingRejected.length,0);
 assert.equal(result.riskRejected.length,0);
 assert.equal(result.executionEnabled,false);
});

test("separates pricing and risk failures instead of ranking them",()=>{
 const badLiquidity=input("no-capacity","bad-1",1n,9_999n);
 const stale=input("stale","stale-1",1n);
 stale.providerProvenance={...stale.providerProvenance,mode:"fixture"};
 const result=evaluateProviderOpportunityCandidates([badLiquidity,stale]);
 assert.equal(result.ranked.length,0);
 assert.ok(result.pricingRejected[0].reasonCodes.includes("PROVIDER_CAPACITY_INSUFFICIENT"));
 assert.ok(result.riskRejected[0].reasonCodes.includes("PROVIDER_PROVENANCE_MISMATCH"));
 assert.ok(result.rejected.length>0);
});

test("uses same-block gas conversion evidence for opportunity pricing",()=>{
 const candidate=input("gas-evidence","gas-1",2n);
 delete candidate.gasCostInStartToken;
 candidate.gasCostConversion={chainId:1,blockNumber:9n,blockHash:hash,nativeGasCost:20n,
  startTokenGasCost:15n,wrappedNative:token,startToken:token,conversionPools:[],slippageBps:0,
  source:"wrapped-native-identity",executionEnabled:false};
 const result=evaluateProviderOpportunityCandidates([candidate]);
 assert.equal(result.ranked.length,1);
 assert.equal(result.ranked[0].quote.gasCost,15n);
});

test("rejects gas conversion evidence from another block or token",()=>{
 const candidate=input("bad-gas-evidence","gas-2",2n);
 delete candidate.gasCostInStartToken;
 candidate.gasCostConversion={chainId:1,blockNumber:8n,blockHash:hash,nativeGasCost:20n,
  startTokenGasCost:15n,wrappedNative:token,startToken:token,conversionPools:[],slippageBps:0,
  source:"wrapped-native-identity",executionEnabled:false};
 const result=evaluateProviderOpportunityCandidates([candidate]);
 assert.equal(result.ranked.length,0);
 assert.ok(result.pricingRejected[0].reasonCodes.includes("GAS_COST_CONVERSION_PROVENANCE_MISMATCH"));
});

test("requires either explicit gas conversion evidence or a start-token gas cost",()=>{
 const candidate=input("missing-gas","gas-3",2n);
 delete candidate.gasCostInStartToken;
 const result=evaluateProviderOpportunityCandidates([candidate]);
 assert.equal(result.ranked.length,0);
 assert.ok(result.pricingRejected[0].reasonCodes.includes("GAS_COST_CONVERSION_REQUIRED"));
});
