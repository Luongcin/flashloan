import test from "node:test";
import assert from "node:assert/strict";
import { priceCycleWithProvider } from "../dist/services/scanner/src/provider-pricing.js";

const a=n=>"0x"+n.toString(16).padStart(40,"0"), hash="0x"+"b".repeat(64);
const edge=(pool,from,to,rin,rout)=>({chainId:1,pool:a(pool),tokenIn:a(from),tokenOut:a(to),reserveIn:BigInt(rin),reserveOut:BigInt(rout),tokenInDecimals:18,tokenOutDecimals:18,blockNumber:50n,blockHash:hash});
const cycle={chainId:1,startToken:a(1),edges:[edge(11,1,2,1_000_000,2_000_000),edge(12,2,1,2_000_000,1_100_000)],blockNumber:50n,blockHash:hash};
const providerQuote={
 deploymentId:"aave-v3-1",chainId:1,protocol:"aave_v3",asset:a(1),amount:10_000n,
 blockNumber:50n,blockHash:hash,liquidity:500_000n,feeAmount:7n,feeModel:"pool_premium_bps",
 reserveActive:true,reservePaused:false,flashLoanEnabled:true,resolvedPool:a(90),
 liquidityHolder:a(91),source:"pinned_block_eth_call",executionEligible:false
};
const base={cycle,amountIn:10_000n,providerQuote,poolFees:[{pool:a(11),feeBps:30},{pool:a(12),feeBps:30}],gasCostInStartToken:10n,slippageBps:20,calculatedAt:2000};

test("provider pricing uses the exact live fee instead of a guessed universal bps",()=>{
 const result=priceCycleWithProvider(base);
 assert.equal(result.status,"priced");
 if(result.status==="priced")assert.equal(result.quote.flashloanPremium,7n);
});
test("rejects insufficient provider liquidity and disabled reserve",()=>{
 const result=priceCycleWithProvider({...base,providerQuote:{...providerQuote,liquidity:9_999n,flashLoanEnabled:false}});
 assert.equal(result.status,"rejected");
 if(result.status==="rejected"){
  assert.ok(result.reasonCodes.includes("PROVIDER_CAPACITY_INSUFFICIENT"));
  assert.ok(result.reasonCodes.includes("PROVIDER_FLASHLOAN_DISABLED"));
 }
});
test("rejects provider quote from a different block or asset",()=>{
 const result=priceCycleWithProvider({...base,providerQuote:{...providerQuote,blockNumber:49n,asset:a(3)}});
 assert.equal(result.status,"rejected");
 if(result.status==="rejected"){
  assert.ok(result.reasonCodes.includes("PROVIDER_BLOCK_MISMATCH"));
  assert.ok(result.reasonCodes.includes("PROVIDER_ASSET_MISMATCH"));
 }
});
test("rejects unavailable fee rather than pricing with a fallback",()=>{
 const result=priceCycleWithProvider({...base,providerQuote:{...providerQuote,feeAmount:null}});
 assert.equal(result.status,"rejected");
 if(result.status==="rejected")assert.ok(result.reasonCodes.includes("PROVIDER_FEE_UNAVAILABLE"));
});

test("rejects missing, duplicate, and unrelated pool fee configurations",()=>{
 const missing=priceCycleWithProvider({...base,poolFees:[{pool:a(11),feeBps:30}]});
 assert.equal(missing.status,"rejected");
 if(missing.status==="rejected")assert.ok(missing.reasonCodes.includes("POOL_FEE_CONFIGURATION_MISSING"));
 const duplicate=priceCycleWithProvider({...base,poolFees:[...base.poolFees,{pool:a(11),feeBps:25}]});
 assert.equal(duplicate.status,"rejected");
 if(duplicate.status==="rejected")assert.ok(duplicate.reasonCodes.includes("DUPLICATE_POOL_FEE_CONFIGURATION"));
 const unrelated=priceCycleWithProvider({...base,poolFees:[{pool:a(11),feeBps:30},{pool:a(12),feeBps:30},{pool:a(13),feeBps:30}]});
 assert.equal(unrelated.status,"rejected");
 if(unrelated.status==="rejected")assert.ok(unrelated.reasonCodes.includes("POOL_FEE_CONFIGURATION_NOT_IN_ROUTE"));
});
test("rejects malformed pool fee instead of throwing or guessing",()=>{
 const result=priceCycleWithProvider({...base,poolFees:[{pool:a(11),feeBps:30},{pool:a(12),feeBps:10001}]});
 assert.equal(result.status,"rejected");
 if(result.status==="rejected")assert.ok(result.reasonCodes.some(code=>code.startsWith("QUOTE_REJECTED:")));
});
