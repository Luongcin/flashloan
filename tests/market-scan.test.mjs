import test from "node:test";
import assert from "node:assert/strict";
import { scanRegisteredMarket } from "../dist/services/scanner/src/main.js";
import { PoolRegistry } from "../dist/services/scanner/src/pool-registry.js";
const hash="0x"+"e".repeat(64);
function fakeFetch(handler){return async(_url,init)=>{const req=JSON.parse(init.body);return new Response(JSON.stringify({jsonrpc:"2.0",id:req.id,result:handler(req)}));};}
test("scanner entry point runs a read-only market snapshot using configured chain RPC",async()=>{
 const registry=new PoolRegistry();const methods=[];
 const fetchImpl=fakeFetch(req=>{methods.push(req.method);
  if(req.method==="eth_chainId")return "0x1";
  if(req.method==="eth_getBlockByNumber")return {number:"0x10",hash,timestamp:"0x65"};
  throw new Error("Unexpected RPC method");
 });
 const result=await scanRegisteredMarket({chainId:1,registry,env:{ETHEREUM_RPC_URL:"https://rpc.example"},fetchImpl,now:()=>200000});
 assert.equal(result.chainId,1);assert.equal(result.blockNumber,16n);
 assert.equal(result.pools.length,0);assert.equal(result.cycles.length,0);
 assert.equal(result.executionEnabled,false);
 assert.ok(methods.includes("eth_chainId"));
});
test("scanner entry point rejects missing or unsupported RPC configuration",async()=>{
 const registry=new PoolRegistry();
 await assert.rejects(()=>scanRegisteredMarket({chainId:1,registry,env:{}}),/RPC is not configured/);
 await assert.rejects(()=>scanRegisteredMarket({chainId:999,registry,env:{}}),/Unsupported chain/);
});
