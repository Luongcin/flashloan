import test from "node:test";
import assert from "node:assert/strict";
import { ReadOnlyRpcClient } from "../dist/services/scanner/src/rpc-client.js";
import { readArbitrumGasComponents } from "../dist/services/scanner/src/arbitrum-gas.js";

const HASH="0x"+"a".repeat(64);
const TO="0x0000000000000000000000000000000000000011";
const DATA="0x12345678";
const word=n=>BigInt(n).toString(16).padStart(64,"0");
function rpcStub({chain="0xa4b1",hash=HASH,changeHash=false,result="0x"+word(100_000)+word(30_000)+word(10)+word(2)}={}) {
 const calls=[]; let blocks=0;
 const fetchImpl=async(_url,init)=>{
  const req=JSON.parse(init.body); calls.push(req);
  let value;
  if(req.method==="eth_chainId") value=chain;
  else if(req.method==="eth_getBlockByNumber") { blocks++; value={number:"0x64",hash:changeHash&&blocks>1?"0x"+"b".repeat(64):hash,timestamp:"0x67500000"}; }
  else if(req.method==="eth_call") value=result;
  else throw new Error("Unexpected RPC method "+req.method);
  return new Response(JSON.stringify({jsonrpc:"2.0",id:req.id,result:value}),{status:200,headers:{"content-type":"application/json"}});
 };
 return {fetchImpl,calls};
}
function makeRpc(stub){return new ReadOnlyRpcClient({url:"https://arb1.example",fetchImpl:stub.fetchImpl});}

test("reads Arbitrum NodeInterface gas components at a pinned block",async()=>{
 const stub=rpcStub();
 const quote=await readArbitrumGasComponents({chainId:42161,blockNumber:100n,transactionTo:TO,
  transactionCalldata:DATA,rpc:makeRpc(stub)});
 assert.equal(quote.gasEstimate,100_000n);
 assert.equal(quote.gasEstimateForL1,30_000n);
 assert.equal(quote.gasEstimateForL2,70_000n);
 assert.equal(quote.l1NativeFeeUpperBound,300_000n);
 assert.equal(quote.totalNativeFeeUpperBound,1_000_000n);
 assert.equal(quote.blockHash,HASH);
 assert.equal(quote.executionEnabled,false);
 const call=stub.calls.find(x=>x.method==="eth_call");
 assert.equal(call.params[0].to,"0x00000000000000000000000000000000000000C8");
 assert.equal(call.params[1],"0x64");
 assert.equal(call.params[0].data,"0xc94e6eeb"+TO.slice(2).toLowerCase().padStart(64,"0")+"0".repeat(64)+word(96)+word(4)+"12345678"+"0".repeat(56));
});

test("rejects wrong chain, invalid gas components and changed block hash",async()=>{
 const wrong=rpcStub({chain:"0x1"});
 await assert.rejects(readArbitrumGasComponents({chainId:42161,blockNumber:100n,transactionTo:TO,transactionCalldata:DATA,rpc:makeRpc(wrong)}),/ARBITRUM_GAS_CHAIN_MISMATCH/);
 const invalid=rpcStub({result:"0x"+word(10)+word(20)+word(0)+word(2)});
 await assert.rejects(readArbitrumGasComponents({chainId:42161,blockNumber:100n,transactionTo:TO,transactionCalldata:DATA,rpc:makeRpc(invalid)}),/ARBITRUM_GAS_INVALID_COMPONENTS/);
 const reorg=rpcStub({changeHash:true});
 await assert.rejects(readArbitrumGasComponents({chainId:42161,blockNumber:100n,transactionTo:TO,transactionCalldata:DATA,rpc:makeRpc(reorg)}),/ARBITRUM_GAS_BLOCK_HASH_CHANGED/);
});

test("rejects unsupported chains and malformed calldata or ABI return data",async()=>{
 const stub=rpcStub();
 await assert.rejects(readArbitrumGasComponents({chainId:10,blockNumber:100n,transactionTo:TO,transactionCalldata:DATA,rpc:makeRpc(stub)}),/ARBITRUM_GAS_UNSUPPORTED_CHAIN/);
 await assert.rejects(readArbitrumGasComponents({chainId:42161,blockNumber:100n,transactionTo:TO,transactionCalldata:"0x123",rpc:makeRpc(stub)}),/even-length/);
 const malformed=rpcStub({result:"0x1234"});
 await assert.rejects(readArbitrumGasComponents({chainId:42161,blockNumber:100n,transactionTo:TO,transactionCalldata:DATA,rpc:makeRpc(malformed)}),/ARBITRUM_GAS_MALFORMED_RESULT/);
});
