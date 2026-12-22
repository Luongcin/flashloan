import type { Address, ChainId, Hex } from "../../../packages/domain/src/index.js";
import { calculateNetProfit } from "../../../packages/domain/src/index.js";
import type { CycleCandidate, MarketEdge } from "./market-graph.js";

export interface PoolFeeConfig { pool:Address; feeBps:number; }
export interface ProfitQuoteInput {
  cycle:CycleCandidate;
  amountIn:bigint;
  poolFees:readonly PoolFeeConfig[];
  flashloanPremiumBps:number;
  /** Exact provider-returned fee in start-token base units; overrides bps when present. */
  flashloanFeeAmount?:bigint;
  gasCostInStartToken:bigint;
  slippageBps:number;
  otherCostsInStartToken?:bigint;
  calculatedAt?:number;
}
export interface HopQuote {
  pool:Address; tokenIn:Address; tokenOut:Address;
  amountIn:bigint; amountAfterFee:bigint; amountOut:bigint; feeBps:number;
}
export interface ArbitrageQuote {
  chainId:ChainId; startToken:Address; amountIn:bigint; amountOut:bigint;
  conservativeAmountOut:bigint; grossProfit:bigint; flashloanPremium:bigint;
  gasCost:bigint; slippageAllowance:bigint; otherCosts:bigint;
  netProfit:bigint; hops:readonly HopQuote[]; blockNumber:bigint; blockHash:Hex;
  calculatedAt:number; modelVersion:"constant-product-v1";
}
function validateBps(value:number,label:string):void{
 if(!Number.isInteger(value)||value<0||value>10_000)throw new RangeError(label+" must be an integer from 0 to 10000");
}
/** Integer-only constant-product quote. Fee is explicit per pool; never assumes a DEX fee tier. */
export function quoteConstantProduct(edge:MarketEdge,amountIn:bigint,feeBps:number):HopQuote{
 validateBps(feeBps,"feeBps");
 if(amountIn<=0n)throw new RangeError("amountIn must be positive");
 if(edge.reserveIn<=0n||edge.reserveOut<=0n)throw new RangeError("Pool reserves must be positive");
 if(edge.tokenIn.toLowerCase()===edge.tokenOut.toLowerCase())throw new Error("Route leg tokens must differ");
 const feeAdjustedNumerator=amountIn*BigInt(10_000-feeBps);
 const amountAfterFee=feeAdjustedNumerator/10_000n;
 if(amountAfterFee<=0n)throw new Error("Input amount is fully consumed by fee rounding");
 // Keep the fee fraction exact through the AMM division; avoid double-rounding.
 const amountOut=feeAdjustedNumerator*edge.reserveOut/(edge.reserveIn*10_000n+feeAdjustedNumerator);
 if(amountOut<=0n||amountOut>=edge.reserveOut)throw new Error("Invalid output amount");
 return {pool:edge.pool,tokenIn:edge.tokenIn,tokenOut:edge.tokenOut,amountIn,amountAfterFee,amountOut,feeBps};
}
/** Price a same-chain cycle. Gas and other costs must already be converted to start-token base units. */
export function quoteArbitrage(input:ProfitQuoteInput):ArbitrageQuote{
 if(input.amountIn<=0n)throw new RangeError("amountIn must be positive");
 validateBps(input.flashloanPremiumBps,"flashloanPremiumBps");
 if(input.flashloanFeeAmount!==undefined&&input.flashloanFeeAmount<0n)throw new RangeError("flashloanFeeAmount must be non-negative");
 validateBps(input.slippageBps,"slippageBps");
 if(input.gasCostInStartToken<0n||(input.otherCostsInStartToken??0n)<0n)throw new RangeError("Costs must be non-negative");
 const edges=input.cycle.edges;
 if(edges.length<2)throw new Error("Arbitrage cycle must contain at least two hops");
 if(edges.length>6)throw new Error("Arbitrage cycle exceeds six hops");
 const feeMap=new Map<string,number>();
 for(const fee of input.poolFees){
  validateBps(fee.feeBps,"pool fee");
  const key=fee.pool.toLowerCase();
  if(feeMap.has(key))throw new Error("Duplicate pool fee configuration");
  feeMap.set(key,fee.feeBps);
 }
 let amount=input.amountIn;
 const hops:HopQuote[]=[];
 for(let i=0;i<edges.length;i++){
  const edge=edges[i]!;
  const next=edges[(i+1)%edges.length]!;
  if(edge.chainId!==input.cycle.chainId||edge.blockNumber!==input.cycle.blockNumber||edge.blockHash.toLowerCase()!==input.cycle.blockHash.toLowerCase())throw new Error("Route block or chain mismatch");
  if(i>0&&edges[i-1]!.tokenOut.toLowerCase()!==edge.tokenIn.toLowerCase())throw new Error("Route token continuity mismatch");
  if(edge.tokenOut.toLowerCase()!==next.tokenIn.toLowerCase())throw new Error("Cycle is not closed and contiguous");
  const fee=feeMap.get(edge.pool.toLowerCase());
  if(fee===undefined)throw new Error("Missing explicit fee configuration for pool "+edge.pool);
  const hop=quoteConstantProduct(edge,amount,fee);
  hops.push(hop);amount=hop.amountOut;
 }
 if(edges[0]!.tokenIn.toLowerCase()!==edges[edges.length-1]!.tokenOut.toLowerCase())throw new Error("Cycle does not return to start token");
 const grossProfit=amount-input.amountIn;
 const conservativeAmountOut=amount*(10_000n-BigInt(input.slippageBps))/10_000n;
 const slippageAllowance=amount-conservativeAmountOut;
 const flashloanPremium=input.flashloanFeeAmount??(input.amountIn*BigInt(input.flashloanPremiumBps)/10_000n);
 const otherCosts=input.otherCostsInStartToken??0n;
 const netProfit=calculateNetProfit({grossProfit,flashloanPremium,dexFees:0n,gasCost:input.gasCostInStartToken,slippageAllowance,otherCosts});
 const calculatedAt=input.calculatedAt??Date.now();
 if(!Number.isSafeInteger(calculatedAt)||calculatedAt<=0)throw new RangeError("calculatedAt must be a positive safe integer");
 return {chainId:input.cycle.chainId,startToken:input.cycle.startToken,amountIn:input.amountIn,amountOut:amount,
  conservativeAmountOut,grossProfit,flashloanPremium,gasCost:input.gasCostInStartToken,slippageAllowance,
  otherCosts,netProfit,hops,blockNumber:input.cycle.blockNumber,blockHash:input.cycle.blockHash,
  calculatedAt,modelVersion:"constant-product-v1"};
}
