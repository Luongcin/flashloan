import test from "node:test";
import assert from "node:assert/strict";
import { assessArbitrageRisk } from "../dist/services/scanner/src/risk-engine.js";
const hash="0x"+"c".repeat(64),token="0x"+"1".repeat(40);
const quote={chainId:1,startToken:token,amountIn:1000n,amountOut:1200n,conservativeAmountOut:1190n,grossProfit:200n,flashloanPremium:1n,gasCost:5n,slippageAllowance:10n,otherCosts:0n,netProfit:184n,hops:[{},{}],blockNumber:9n,blockHash:hash,calculatedAt:1000,modelVersion:"constant-product-v1"};
const provenance=[{chainId:1,blockNumber:9n,blockHash:hash,observedAt:900,retrievedAt:950,source:"rpc:primary",mode:"live"}];
const policy={version:"risk-v1",allowedChainIds:[1],minimumNetProfit:100n,maximumInputAmount:2000n,maximumGasCost:10n,maximumSlippageBps:100,maximumDataAgeMs:500,maximumHops:3};
test("approves a fresh live quote inside all configured limits",()=>{
 const result=assessArbitrageRisk({quote,provenance,policy,now:1100});
 assert.equal(result.approved,true);assert.deepEqual(result.reasonCodes,[]);
});
test("rejects stale, fixture, mismatched, and over-limit evidence",()=>{
 const result=assessArbitrageRisk({quote,provenance:[{...provenance[0],mode:"fixture",observedAt:400,retrievedAt:500,blockNumber:8n}],policy:{...policy,maximumInputAmount:500n},now:1100});
 assert.equal(result.approved,false);
 for(const reason of ["NON_LIVE_DATA","PROVENANCE_BLOCK_MISMATCH","STALE_DATA","INPUT_AMOUNT_LIMIT_EXCEEDED"])assert.ok(result.reasonCodes.includes(reason));
});
test("rejects missing provenance and disallowed chain",()=>{
 const result=assessArbitrageRisk({quote:{...quote,chainId:8453},provenance:[],policy,now:1100});
 assert.ok(result.reasonCodes.includes("CHAIN_NOT_ALLOWED"));assert.ok(result.reasonCodes.includes("PROVENANCE_MISSING"));
});
