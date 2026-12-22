import test from "node:test";
import assert from "node:assert/strict";
import { assessProviderArbitrageRisk } from "../dist/services/scanner/src/provider-risk.js";

const hash="0x"+"c".repeat(64),token="0x"+"1".repeat(40),providerAddress="0x"+"2".repeat(40);
const quote={chainId:1,startToken:token,amountIn:1000n,amountOut:1200n,conservativeAmountOut:1190n,grossProfit:200n,flashloanPremium:1n,gasCost:5n,slippageAllowance:10n,otherCosts:0n,netProfit:184n,hops:[{},{}],blockNumber:9n,blockHash:hash,calculatedAt:1000,modelVersion:"constant-product-v1"};
const providerQuote={deploymentId:"aave-v3-1",chainId:1,protocol:"aave_v3",asset:token,amount:1000n,blockNumber:9n,blockHash:hash,liquidity:5000n,feeAmount:1n,feeModel:"pool_premium_bps",reserveActive:true,reservePaused:false,flashLoanEnabled:true,liquidityHolder:providerAddress,source:"pinned_block_eth_call",executionEligible:false};
const provenance={chainId:1,blockNumber:9n,blockHash:hash,observedAt:900,retrievedAt:950,source:"rpc:market",mode:"live"};
const providerProvenance={...provenance,source:"pinned_block_eth_call"};
const policy={version:"risk-v1",allowedChainIds:[1],minimumNetProfit:100n,maximumInputAmount:2000n,maximumGasCost:10n,maximumSlippageBps:100,maximumDataAgeMs:500,maximumHops:3};

test("approves provider quote only when provider and market evidence share the exact live block",()=>{
 const result=assessProviderArbitrageRisk({quote,providerQuote,provenance:[provenance],providerProvenance,policy,now:1100});
 assert.equal(result.approved,true);
 assert.equal(result.providerDeploymentId,"aave-v3-1");
});
test("rejects provider quote with mismatched block hash or capacity",()=>{
 const result=assessProviderArbitrageRisk({quote,providerQuote:{...providerQuote,blockHash:"0x"+"d".repeat(64),liquidity:999n},provenance:[provenance],providerProvenance,policy,now:1100});
 assert.equal(result.approved,false);
 assert.ok(result.reasonCodes.includes("PROVIDER_BLOCK_MISMATCH"));
 assert.ok(result.reasonCodes.includes("PROVIDER_CAPACITY_INSUFFICIENT"));
});
test("rejects fixture or mismatched provider provenance",()=>{
 const result=assessProviderArbitrageRisk({quote,providerQuote,provenance:[provenance],providerProvenance:{...providerProvenance,mode:"fixture"},policy,now:1100});
 assert.equal(result.approved,false);
 assert.ok(result.reasonCodes.includes("NON_LIVE_DATA"));
 assert.ok(result.reasonCodes.includes("PROVIDER_PROVENANCE_MISMATCH"));
});
test("rejects provider fee mismatch and disabled flashloan",()=>{
 const result=assessProviderArbitrageRisk({quote,providerQuote:{...providerQuote,feeAmount:2n,flashLoanEnabled:false},provenance:[provenance],providerProvenance,policy,now:1100});
 assert.equal(result.approved,false);
 assert.ok(result.reasonCodes.includes("PROVIDER_FEE_MISMATCH"));
 assert.ok(result.reasonCodes.includes("PROVIDER_FLASHLOAN_DISABLED"));
});
