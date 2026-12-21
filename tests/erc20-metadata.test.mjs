import test from "node:test";
import assert from "node:assert/strict";
import { ReadOnlyRpcClient } from "../dist/services/scanner/src/rpc-client.js";
import { readErc20Metadata } from "../dist/services/scanner/src/erc20-metadata.js";
const hash="0x"+"a".repeat(64), token="0x"+"1".repeat(40);
function word(n){return BigInt(n).toString(16).padStart(64,"0");}
function fetchFor(request){
 const method=request.method;
 if(method==="eth_getBlockByNumber") return {result:{number:"0x20",hash,timestamp:"0x65"}};
 if(method==="eth_call"){
  const data=request.params[0].data;
  if(data==="0x313ce567") return {result:"0x"+word(18)};
  if(data==="0x95d89b41"){
   const symbol=Buffer.from("WETH","utf8").toString("hex").padEnd(64,"0");
   return {result:"0x"+word(32)+word(4)+symbol};
  }
 }
 throw new Error("Unexpected RPC method");
}
test("reads ERC-20 metadata pinned to one block with live provenance",async()=>{
 const calls=[];
 const client=new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl:async(_u,init)=>{
  const req=JSON.parse(init.body); calls.push(req);
  return new Response(JSON.stringify({jsonrpc:"2.0",id:req.id,...fetchFor(req)}));
 }});
 const result=await readErc20Metadata({client,chainId:1,token,source:"test-rpc",now:()=>200000});
 assert.equal(result.decimals,18); assert.equal(result.symbol,"WETH");
 assert.equal(result.blockNumber,32n); assert.equal(result.provenance.mode,"live");
 assert.deepEqual(calls.filter(c=>c.method==="eth_call").map(c=>c.params[1]),["0x20","0x20"]);
});
test("rejects malformed decimals and invalid token address",async()=>{
 const client=new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl:async(_u,init)=>{
  const req=JSON.parse(init.body); const result=req.method==="eth_getBlockByNumber"?{number:"0x20",hash,timestamp:"0x65"}:"0x"+"f".repeat(64);
  return new Response(JSON.stringify({jsonrpc:"2.0",id:req.id,result}));
 }});
 await assert.rejects(()=>readErc20Metadata({client,chainId:1,token,source:"rpc",now:()=>200000}));
 await assert.rejects(()=>readErc20Metadata({client,chainId:1,token:"bad",source:"rpc"}),TypeError);
});
