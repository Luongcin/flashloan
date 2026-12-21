import test from "node:test";
import assert from "node:assert/strict";
import { quoteConstantProduct, quoteArbitrage } from "../dist/services/scanner/src/profit-engine.js";
const a=n=>"0x"+n.toString(16).padStart(40,"0"),hash="0x"+"b".repeat(64);
const edge=(pool,from,to,rin,rout)=>({chainId:1,pool:a(pool),tokenIn:a(from),tokenOut:a(to),reserveIn:BigInt(rin),reserveOut:BigInt(rout),tokenInDecimals:18,tokenOutDecimals:18,blockNumber:50n,blockHash:hash});
const cycle={chainId:1,startToken:a(1),edges:[edge(11,1,2,1_000_000,2_000_000),edge(12,2,1,2_000_000,1_100_000)],blockNumber:50n,blockHash:hash};
test("constant product quote applies explicit fee using integer arithmetic",()=>{
 const q=quoteConstantProduct(edge(11,1,2,1_000_000,2_000_000),10_000n,30);
 assert.equal(q.amountAfterFee,9_970n);assert.ok(q.amountOut>0n);assert.equal(q.feeBps,30);
});
test("arbitrage quote computes conservative net profit and preserves evidence",()=>{
 const q=quoteArbitrage({cycle,amountIn:10_000n,poolFees:[{pool:a(11),feeBps:30},{pool:a(12),feeBps:30}],flashloanPremiumBps:5,gasCostInStartToken:10n,slippageBps:20,calculatedAt:2000});
 assert.equal(q.blockNumber,50n);assert.equal(q.hops.length,2);assert.equal(q.modelVersion,"constant-product-v1");
 assert.equal(q.slippageAllowance,q.amountOut-q.conservativeAmountOut);
 assert.equal(q.netProfit,q.grossProfit-q.flashloanPremium-q.gasCost-q.slippageAllowance);
});
test("missing fee configuration, invalid cycle, and invalid bps fail closed",()=>{
 assert.throws(()=>quoteArbitrage({cycle,amountIn:100n,poolFees:[],flashloanPremiumBps:5,gasCostInStartToken:0n,slippageBps:0}),/Missing explicit fee/);
 assert.throws(()=>quoteConstantProduct(edge(1,1,2,100,100),10n,10001),RangeError);
 assert.throws(()=>quoteArbitrage({cycle:{...cycle,edges:[cycle.edges[0]]},amountIn:10n,poolFees:[{pool:a(11),feeBps:30}],flashloanPremiumBps:5,gasCostInStartToken:0n,slippageBps:0}),/at least two/);
});
