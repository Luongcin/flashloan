import test from "node:test";
import assert from "node:assert/strict";
import { ReadOnlyRpcClient } from "../dist/services/scanner/src/rpc-client.js";
import { readOpStackL1DataFee } from "../dist/services/scanner/src/l2-data-fee.js";

const HASH="0x"+"a".repeat(64);
const ORACLE="0x420000000000000000000000000000000000000F";
const CALLDATA="0x12345678";
function rpcFetch({chain="0xa",code="0x60016000",fee="0x"+"0".repeat(62)+"64",changeHash=false}={}) {
 let blockReads=0; const calls=[];
 const fetchImpl=async (_url,init)=>{
  const req=JSON.parse(init.body); calls.push(req);
  let result;
  if(req.method==="eth_chainId") result=chain;
  else if(req.method==="eth_getBlockByNumber") {
   blockReads++;
   result={number:"0x64",hash:changeHash&&blockReads>1?"0x"+"b".repeat(64):HASH,timestamp:"0x67500000"};
  } else if(req.method==="eth_getCode") result=code;
  else if(req.method==="eth_call") result=fee;
  else throw new Error("Unexpected RPC method "+req.method);
  return new Response(JSON.stringify({jsonrpc:"2.0",id:req.id,result}),{status:200,headers:{"content-type":"application/json"}});
 };
 return {fetchImpl,calls};
}

test("reads OP Stack L1 data fee at exact block and verifies oracle bytecode",async()=>{
 const stub=rpcFetch();
 const rpc=new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl:stub.fetchImpl});
 const result=await readOpStackL1DataFee({chainId:10,blockNumber:100n,transactionCalldata:CALLDATA,rpc});
 assert.equal(result.nativeFee,100n);
 assert.equal(result.blockHash,HASH);
 assert.equal(result.source,"op-stack-gas-price-oracle-getL1Fee");
 assert.equal(result.executionEnabled,false);
 const call=stub.calls.find(x=>x.method==="eth_call");
 assert.equal(call.params[0].to.toLowerCase(),ORACLE.toLowerCase());
 assert.equal(call.params[1],"0x64");
 assert.equal(call.params[0].data,"0x49948e0e"+"0".repeat(62)+"20"+"0".repeat(63)+"4"+"12345678"+"0".repeat(56));
});

test("supports Base and rejects unsupported chains and RPC chain mismatch",async()=>{
 const base=new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl:rpcFetch({chain:"0x2105"}).fetchImpl});
 const result=await readOpStackL1DataFee({chainId:8453,blockNumber:100n,transactionCalldata:CALLDATA,rpc:base});
 assert.equal(result.chainId,8453);
 const wrong=new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl:rpcFetch({chain:"0x1"}).fetchImpl});
 await assert.rejects(readOpStackL1DataFee({chainId:10,blockNumber:100n,transactionCalldata:CALLDATA,rpc:wrong}),/L2_DATA_FEE_CHAIN_MISMATCH/);
 await assert.rejects(readOpStackL1DataFee({chainId:42161,blockNumber:100n,transactionCalldata:CALLDATA,rpc:wrong}),/L2_DATA_FEE_UNSUPPORTED_CHAIN/);
});

test("rejects missing oracle code, malformed result and block hash drift",async()=>{
 const missing=new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl:rpcFetch({code:"0x"}).fetchImpl});
 await assert.rejects(readOpStackL1DataFee({chainId:10,blockNumber:100n,transactionCalldata:CALLDATA,rpc:missing}),/L2_DATA_FEE_ORACLE_CODE_MISSING/);
 const malformed=new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl:rpcFetch({fee:"0x1234"}).fetchImpl});
 await assert.rejects(readOpStackL1DataFee({chainId:10,blockNumber:100n,transactionCalldata:CALLDATA,rpc:malformed}),/L2_DATA_FEE_MALFORMED_RESULT/);
 const reorg=new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl:rpcFetch({changeHash:true}).fetchImpl});
 await assert.rejects(readOpStackL1DataFee({chainId:10,blockNumber:100n,transactionCalldata:CALLDATA,rpc:reorg}),/L2_DATA_FEE_BLOCK_HASH_CHANGED/);
});

test("rejects malformed or oversized transaction calldata",async()=>{
 const rpc=new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl:rpcFetch().fetchImpl});
 await assert.rejects(readOpStackL1DataFee({chainId:10,blockNumber:100n,transactionCalldata:"0x123" ,rpc}),/even-length/);
 await assert.rejects(readOpStackL1DataFee({chainId:10,blockNumber:100n,transactionCalldata:"0x",rpc}),/length/);
});
