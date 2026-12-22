import test from "node:test";
import assert from "node:assert/strict";
import { ReadOnlyRpcClient } from "../dist/services/scanner/src/rpc-client.js";
import { PoolRegistry } from "../dist/services/scanner/src/pool-registry.js";
import { collectLiveMarketSnapshot } from "../dist/services/scanner/src/market-snapshot.js";
const addr=n=>"0x"+n.toString(16).padStart(40,"0");
const hash="0x"+"c".repeat(64);
const word=n=>BigInt(n).toString(16).padStart(64,"0");
const addressWord=a=>"0".repeat(24)+a.slice(2).toLowerCase();
function clientFor({reorg=false}={}) {
 const pinnedTags=[];
 const fetchImpl=async(_url,init)=>{
  const req=JSON.parse(init.body);let result;
  if(req.method==="eth_chainId")result="0x1";
  else if(req.method==="eth_getBlockByNumber"){
   const tag=req.params[0];pinnedTags.push(tag);
   result={number:"0x64",hash:reorg&&tag!=="latest"?"0x"+"d".repeat(64):hash,timestamp:"0x65"};
  } else if(req.method==="eth_call"){
   const {to,data}=req.params[0];
   if(data==="0x0dfe1681")result="0x"+addressWord(addr(1));
   else if(data==="0xd21220a7")result="0x"+addressWord(addr(2));
   else if(data==="0x0902f1ac")result="0x"+word(1000000)+word(2000000)+word(101);
   else if(data==="0x313ce567")result="0x"+word(18);
   else if(data==="0x95d89b41")result="0x"+word(32)+word(4)+Buffer.from(to===addr(1)?"AAA":"BBB").toString("hex").padEnd(64,"0");
   else throw new Error("Unexpected selector "+data);
  } else throw new Error("Unexpected method "+req.method);
  return new Response(JSON.stringify({jsonrpc:"2.0",id:req.id,result}),{status:200});
 };
 return {rpc:new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl}),pinnedTags};
}
function registry(){
 const r=new PoolRegistry();
 r.register({chainId:1,address:addr(10),protocol:"uniswap-v2-compatible",source:"operator-pool-list"});
 return r;
}
test("collects pool and token state at one block and builds a live graph",async()=>{
 const {rpc,pinnedTags}=clientFor();
 const result=await collectLiveMarketSnapshot({chainId:1,registry:registry(),rpc,now:()=>200000});
 assert.equal(result.blockNumber,100n);
 assert.equal(result.pools.length,1);
 assert.equal(result.tokens.length,2);
 assert.equal(result.graph.edges.length,2);
 assert.equal(result.cycles.length,0);
 assert.equal(result.executionEnabled,false);
 assert.ok(pinnedTags.includes("latest"));
 assert.ok(pinnedTags.filter(x=>x==="0x64").length>=2);
 assert.ok(result.pools.every(x=>x.blockHash===hash));
 assert.ok(result.tokens.every(x=>x.blockHash===hash));
});
test("fails closed if the pinned block hash changes during collection",async()=>{
 const {rpc}=clientFor({reorg:true});
 await assert.rejects(()=>collectLiveMarketSnapshot({chainId:1,registry:registry(),rpc,now:()=>200000}),/MARKET_SNAPSHOT_REORG_DETECTED/);
});
test("rejects wrong chain and invalid concurrency",async()=>{
 const {rpc}=clientFor();
 await assert.rejects(()=>collectLiveMarketSnapshot({chainId:8453,registry:registry(),rpc}),/chain/);
 await assert.rejects(()=>collectLiveMarketSnapshot({chainId:1,registry:registry(),rpc,concurrency:0}),RangeError);
});
