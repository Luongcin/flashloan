import test from "node:test";
import assert from "node:assert/strict";
import { convertNativeGasCost } from "../dist/services/scanner/src/gas-cost-converter.js";

const hash="0x"+"a".repeat(64);
const wrapped="0x0000000000000000000000000000000000000011";
const token="0x0000000000000000000000000000000000000022";
const pool="0x0000000000000000000000000000000000000033";
const gasQuote={chainId:1,blockNumber:100n,blockHash:hash,baseFeePerGas:10n,priorityFeePerGas:2n,
 maxFeePerGas:22n,gasPriceEstimate:12n,gasUsedRatio:0.5,observedAt:1_800_000_000_000,
 source:"eth_feeHistory",denomination:"native",executionEnabled:false};
const edge={chainId:1,pool,tokenIn:wrapped,tokenOut:token,reserveIn:10n**20n,reserveOut:2n*10n**20n,
 tokenInDecimals:18,tokenOutDecimals:6,blockNumber:100n,blockHash:hash};
const common={gasQuote,gasUsed:100_000n,wrappedNative:wrapped,wrappedNativeDecimals:18,startToken:token,
 startTokenDecimals:6,conversionRoute:[edge],poolFees:[{pool,feeBps:30}],slippageBps:100};

test("converts native gas into start-token units using explicit same-block V2 route",()=>{
 const result=convertNativeGasCost(common);
 assert.equal(result.nativeGasCost,2_200_000n);
 assert(result.startTokenGasCost>0n);
 assert.equal(result.source,"explicit-v2-conversion-route");
 assert.deepEqual(result.conversionPools,[pool]);
 assert.equal(result.blockHash,hash);
 assert.equal(result.executionEnabled,false);
});

test("supports wrapped-native identity only with verified 18 decimals",()=>{
 const result=convertNativeGasCost({...common,startToken:wrapped,startTokenDecimals:18,conversionRoute:[],poolFees:[]});
 assert.equal(result.startTokenGasCost,2_200_000n);
 assert.equal(result.source,"wrapped-native-identity");
});

test("rejects missing fees, block mismatch, wrong output and unsupported L2 fee assumptions",()=>{
 assert.throws(()=>convertNativeGasCost({...common,poolFees:[]}),/GAS_CONVERSION_POOL_FEE_MISSING/);
 assert.throws(()=>convertNativeGasCost({...common,conversionRoute:[{...edge,blockNumber:99n}]}),/GAS_CONVERSION_BLOCK_MISMATCH/);
 assert.throws(()=>convertNativeGasCost({...common,startToken:"0x0000000000000000000000000000000000000044",startTokenDecimals:18}),/GAS_CONVERSION_ROUTE_WRONG_OUTPUT_TOKEN/);
 assert.throws(()=>convertNativeGasCost({...common,l1DataFeeNative:-1n}),/L1 data fee/);
});

test("rejects unverified decimals and malformed conversion routes",()=>{
 assert.throws(()=>convertNativeGasCost({...common,wrappedNativeDecimals:9}),/WRAPPED_NATIVE_MUST_HAVE_18_DECIMALS/);
 assert.throws(()=>convertNativeGasCost({...common,conversionRoute:[]}),/GAS_CONVERSION_ROUTE_REQUIRED/);
 assert.throws(()=>convertNativeGasCost({...common,conversionRoute:[{...edge,tokenInDecimals:6}]}),/WRAPPED_NATIVE_ROUTE_DECIMALS_MISMATCH/);
});
