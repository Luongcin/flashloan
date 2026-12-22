import test from "node:test";
import assert from "node:assert/strict";
import { scanFactoryAndMarket } from "../dist/services/scanner/src/main.js";
const factory="0x00000000000000000000000000000000000000f0";
const hash="0x"+"e".repeat(64);
function fakeFetch(handler){return async(_url,init)=>{const req=JSON.parse(init.body);return new Response(JSON.stringify({jsonrpc:"2.0",id:req.id,result:handler(req)}));};}
test("factory discovery feeds verified registry into the live market snapshot",async()=>{
 const methods=[];
 const fetchImpl=fakeFetch(req=>{methods.push(req.method);
  if(req.method==="eth_chainId")return "0x1";
  if(req.method==="eth_blockNumber")return "0x100";
  if(req.method==="eth_getBlockByNumber")return {number:req.params[0]==="latest"?"0x100":req.params[0],hash,timestamp:"0x65000000"};
  if(req.method==="eth_getCode")return "0x60016000";
  if(req.method==="eth_getLogs")return [];
  throw new Error("Unexpected RPC method: "+req.method);
 });
 const result=await scanFactoryAndMarket({
  config:{chainId:1,factory,source:"official-factory-source",fromBlock:1n,chunkSize:64},
  env:{ETHEREUM_RPC_URL:"https://rpc.example"},fetchImpl,now:()=>2000000000000
 });
 assert.equal(result.discovery.scannedBlocks,256n);
 assert.equal(result.discovery.registered.length,0);
 assert.equal(result.market.chainId,1);
 assert.equal(result.market.pools.length,0);
 assert.equal(result.market.cycles.length,0);
 assert.equal(result.executionEnabled,false);
 assert.ok(methods.includes("eth_getLogs"));
 assert.ok(methods.includes("eth_getBlockByNumber"));
});
test("factory-to-market pipeline rejects an RPC for another chain",async()=>{
 const fetchImpl=fakeFetch(req=>req.method==="eth_chainId"?"0x2105":null);
 await assert.rejects(()=>scanFactoryAndMarket({
  config:{chainId:1,factory,source:"official-factory-source",fromBlock:1n},
  env:{ETHEREUM_RPC_URL:"https://rpc.example"},fetchImpl
 }),/chain mismatch/i);
});
