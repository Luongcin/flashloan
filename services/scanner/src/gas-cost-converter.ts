import type { Address, ChainId, Hex } from "../../../packages/domain/src/index.js";
import type { GasOracleQuote } from "./gas-oracle.js";
import type { L2DataFeeQuote } from "./l2-data-fee.js";
import type { ArbitrumGasComponentsQuote } from "./arbitrum-gas.js";
import type { MarketEdge } from "./market-graph.js";
import { quoteConstantProduct, type PoolFeeConfig } from "./profit-engine.js";

export interface GasCostConversion {
  chainId: ChainId;
  blockNumber: bigint;
  blockHash: Hex;
  nativeGasCost: bigint;
  startTokenGasCost: bigint;
  wrappedNative: Address;
  startToken: Address;
  conversionPools: readonly Address[];
  slippageBps: number;
  source: "explicit-v2-conversion-route" | "wrapped-native-identity";
  executionEnabled: false;
}

function validateBps(value:number):void {
  if(!Number.isInteger(value)||value<0||value>10_000) throw new RangeError("slippageBps must be from 0 to 10000");
}

/** Convert pinned native gas and optional same-block L2 data fee into start-token units. */
export function convertNativeGasCost(args:{
  gasQuote:GasOracleQuote;
  gasUsed:bigint;
  wrappedNative:Address;
  wrappedNativeDecimals:number;
  startToken:Address;
  startTokenDecimals:number;
  conversionRoute:readonly MarketEdge[];
  poolFees:readonly PoolFeeConfig[];
  slippageBps:number;
  l2DataFeeQuote?:L2DataFeeQuote;
  arbitrumGasComponents?:ArbitrumGasComponentsQuote;
}):GasCostConversion {
  validateBps(args.slippageBps);
  if(args.gasUsed<=0n) throw new RangeError("gasUsed must be positive");
  if(!/^0x[0-9a-fA-F]{40}$/.test(args.wrappedNative)||!/^0x[0-9a-fA-F]{40}$/.test(args.startToken)) throw new TypeError("Invalid token address");
  if(!Number.isInteger(args.wrappedNativeDecimals)||args.wrappedNativeDecimals!==18) throw new Error("WRAPPED_NATIVE_MUST_HAVE_18_DECIMALS");
  if(!Number.isInteger(args.startTokenDecimals)||args.startTokenDecimals<0||args.startTokenDecimals>255) throw new Error("INVALID_START_TOKEN_DECIMALS");
  const q=args.gasQuote;
  if(q.executionEnabled!==false||q.denomination!=="native") throw new Error("UNSUPPORTED_GAS_QUOTE");
  if(q.maxFeePerGas<=0n) throw new Error("INVALID_MAX_FEE_PER_GAS");
  if(args.arbitrumGasComponents) {
    const arb=args.arbitrumGasComponents;
    if(arb.executionEnabled!==false||q.chainId!==42161||arb.chainId!==q.chainId||
      arb.blockNumber!==q.blockNumber||arb.blockHash.toLowerCase()!==q.blockHash.toLowerCase()||
      arb.gasEstimateForL2<=0n||arb.gasEstimateForL1<0n||arb.gasEstimateForL1+arb.gasEstimateForL2!==arb.gasEstimate||
      arb.baseFee!==q.baseFeePerGas||arb.l1NativeFeeUpperBound!==arb.gasEstimateForL1*arb.baseFee) {
      throw new Error("ARBITRUM_GAS_COMPONENTS_PROVENANCE_MISMATCH");
    }
    if(args.gasUsed!==arb.gasEstimateForL2) throw new Error("ARBITRUM_L2_GAS_ESTIMATE_MISMATCH");
    if(args.l2DataFeeQuote) throw new Error("ARBITRUM_AND_GENERIC_L2_FEES_CANNOT_BE_COMBINED");
  }
  if(args.l2DataFeeQuote) {
    const fee=args.l2DataFeeQuote;
    if(fee.executionEnabled!==false||fee.chainId!==q.chainId||fee.blockNumber!==q.blockNumber||
       fee.blockHash.toLowerCase()!==q.blockHash.toLowerCase()||fee.nativeFee<0n) {
      throw new Error("L2_DATA_FEE_PROVENANCE_MISMATCH");
    }
  }
  const nativeGasCost=args.arbitrumGasComponents
    ? args.arbitrumGasComponents.gasEstimateForL2*args.arbitrumGasComponents.baseFee+args.arbitrumGasComponents.l1NativeFeeUpperBound
    : args.gasUsed*q.maxFeePerGas+(args.l2DataFeeQuote?.nativeFee??0n);
  const identity=args.wrappedNative.toLowerCase()===args.startToken.toLowerCase();
  if(identity) {
    if(args.startTokenDecimals!==18) throw new Error("NATIVE_WRAPPED_TOKEN_DECIMAL_MISMATCH");
    if(args.conversionRoute.length!==0) throw new Error("IDENTITY_CONVERSION_MUST_NOT_INCLUDE_ROUTE");
    return {chainId:q.chainId,blockNumber:q.blockNumber,blockHash:q.blockHash,nativeGasCost,
      startTokenGasCost:nativeGasCost,wrappedNative:args.wrappedNative,startToken:args.startToken,
      conversionPools:[],slippageBps:0,source:"wrapped-native-identity",executionEnabled:false};
  }
  if(args.conversionRoute.length===0||args.conversionRoute.length>3) throw new Error("GAS_CONVERSION_ROUTE_REQUIRED_OR_TOO_LONG");
  const feeMap=new Map<string,number>();
  for(const fee of args.poolFees) {
    const key=fee.pool.toLowerCase();
    if(feeMap.has(key)) throw new Error("DUPLICATE_GAS_CONVERSION_POOL_FEE");
    if(!Number.isInteger(fee.feeBps)||fee.feeBps<0||fee.feeBps>10_000) throw new Error("INVALID_GAS_CONVERSION_POOL_FEE");
    feeMap.set(key,fee.feeBps);
  }
  let amount=nativeGasCost;
  let current=args.wrappedNative.toLowerCase();
  const pools:Address[]=[];
  for(const edge of args.conversionRoute) {
    if(edge.chainId!==q.chainId||edge.blockNumber!==q.blockNumber||edge.blockHash.toLowerCase()!==q.blockHash.toLowerCase()) throw new Error("GAS_CONVERSION_BLOCK_MISMATCH");
    if(edge.tokenIn.toLowerCase()!==current) throw new Error("GAS_CONVERSION_ROUTE_NOT_CONTIGUOUS");
    if(edge.tokenInDecimals!==18 && pools.length===0) throw new Error("WRAPPED_NATIVE_ROUTE_DECIMALS_MISMATCH");
    const fee=feeMap.get(edge.pool.toLowerCase());
    if(fee===undefined) throw new Error("GAS_CONVERSION_POOL_FEE_MISSING");
    const hop=quoteConstantProduct(edge,amount,fee);
    amount=hop.amountOut;
    current=edge.tokenOut.toLowerCase();
    pools.push(edge.pool);
  }
  if(current!==args.startToken.toLowerCase()) throw new Error("GAS_CONVERSION_ROUTE_WRONG_OUTPUT_TOKEN");
  const outputDecimals=args.conversionRoute[args.conversionRoute.length-1]!.tokenOutDecimals;
  if(outputDecimals!==args.startTokenDecimals) throw new Error("GAS_CONVERSION_OUTPUT_DECIMALS_MISMATCH");
  const conservative=amount*(10_000n-BigInt(args.slippageBps))/10_000n;
  if(conservative<=0n) throw new Error("GAS_CONVERSION_OUTPUT_ZERO");
  return {chainId:q.chainId,blockNumber:q.blockNumber,blockHash:q.blockHash,nativeGasCost,
    startTokenGasCost:conservative,wrappedNative:args.wrappedNative,startToken:args.startToken,
    conversionPools:pools,slippageBps:args.slippageBps,source:"explicit-v2-conversion-route",executionEnabled:false};
}
