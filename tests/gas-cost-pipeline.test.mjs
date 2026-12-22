import test from "node:test";
import assert from "node:assert/strict";
import { ReadOnlyRpcClient } from "../dist/services/scanner/src/rpc-client.js";
import { readAndConvertPinnedGasCost } from "../dist/services/scanner/src/gas-cost-pipeline.js";

const HASH="0x"+"a".repeat(64);
const word=n=>BigInt(n).toString(16).padStart(64,"0");
const WRAPPED="0x0000000000000000000000000000000000000011";
function rpcStub(chainId) {
 const calls=[];
 const fetchImpl=async(_url,init)=>{
  const req=JSON.parse(init.body); calls.push(req);
  let result;
  switch(req.method) {
   case "eth_chainId": result="0x"+chainId.toString(16); break;
   case "eth_getBlockByNumber": result={number:"0x64",hash:HASH,timestamp:"0x67500000"}; break;
   case "eth_feeHistory": result={oldestBlock:"0x64",baseFeePerGas:["0xa","0xa"],gasUsedRatio:[0.5],reward:[["0x2"]]}; break;
   case "eth_getCode": result="0x60016000"; break;
   case "eth_call": result=chainId===42161 ? "0x"+word(100_000)+word(30_000)+word(10)+word(2) : "0x"+"0".repeat(62)+"64"; break;
   default: throw new Error("Unexpected method "+req.method);
  }
  return new Response(JSON.stringify({jsonrpc:"2.0",id:req.id,result}),{status:200,headers:{"content-type":"application/json"}});
 };
 return {fetchImpl,calls};
}
function args(chainId,stub) {
 return {chainId,blockNumber:100n,gasUsed:100_000n,wrappedNative:WRAPPED,wrappedNativeDecimals:18,
  startToken:WRAPPED,startTokenDecimals:18,conversionRoute:[],poolFees:[],slippageBps:0,
  rpc:new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl:stub.fetchImpl}),now:()=>1_800_000_000_000};
}

test("composes pinned OP Stack execution gas and exact-calldata L1 fee",async()=>{
 const stub=rpcStub(10);
 const result=await readAndConvertPinnedGasCost({...args(10,stub),transactionCalldata:"0x12345678"});
 assert.equal(result.gasQuote.blockHash,HASH);
 assert.equal(result.l2DataFeeQuote.nativeFee,100n);
 assert.equal(result.conversion.nativeGasCost,2_200_100n);
 assert.equal(result.conversion.startTokenGasCost,2_200_100n);
 assert.equal(result.executionEnabled,false);
 assert.ok(stub.calls.some(call=>call.method==="eth_call"));
});

test("does not apply OP Stack L1 fee logic to Ethereum or other chains",async()=>{
 const stub=rpcStub(1);
 const result=await readAndConvertPinnedGasCost(args(1,stub));
 assert.equal(result.l2DataFeeQuote,undefined);
 assert.equal(result.conversion.nativeGasCost,2_200_000n);
 assert.ok(!stub.calls.some(call=>call.method==="eth_call"));
});

test("requires exact transaction calldata on supported OP Stack chains",async()=>{
 const stub=rpcStub(8453);
 await assert.rejects(readAndConvertPinnedGasCost(args(8453,stub)),/EXACT_TRANSACTION_CALLDATA_REQUIRED_FOR_OP_STACK_FEE/);
});

test("composes Arbitrum NodeInterface L1/L2 gas components into one native cost",async()=>{
 const stub=rpcStub(42161);
 const result=await readAndConvertPinnedGasCost({...args(42161,stub),transactionTo:WRAPPED,transactionCalldata:"0x12345678"});
 assert.equal(result.arbitrumGasComponents.gasEstimateForL2,70_000n);
 assert.equal(result.arbitrumGasComponents.l1NativeFeeUpperBound,300_000n);
 assert.equal(result.conversion.nativeGasCost,1_000_000n);
 assert.equal(result.conversion.startTokenGasCost,1_000_000n);
 assert.equal(result.executionEnabled,false);
});
test("requires exact Arbitrum target and calldata before RPC access",async()=>{
 const stub=rpcStub(42161);
 await assert.rejects(readAndConvertPinnedGasCost(args(42161,stub)),/EXACT_ARBITRUM_TRANSACTION_REQUIRED/);
 assert.equal(stub.calls.length,0);
});
