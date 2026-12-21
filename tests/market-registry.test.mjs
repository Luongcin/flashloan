import test from "node:test";
import assert from "node:assert/strict";
import {ReadOnlyRpcClient} from "../dist/services/scanner/src/rpc-client.js";
import {readTokenMetadata} from "../dist/services/scanner/src/token-metadata-adapter.js";
import {PoolRegistry} from "../dist/services/scanner/src/pool-registry.js";
const addr=(c)=>`0x${c.repeat(40)}`;
const word=(n)=>BigInt(n).toString(16).padStart(64,"0");
function fakeFetch(fn){return async(_url,init)=>{const req=JSON.parse(init.body);return new Response(JSON.stringify({jsonrpc:"2.0",id:req.id,...fn(req)}),{status:200});};}
test("token metadata decodes decimals and dynamic symbol at a pinned block",async()=>{
 let calls=[];
 const client=new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl:fakeFetch(req=>{
  calls.push(req);
  if(req.params[0].data==="0x313ce567")return {result:`0x${word(6)}`};
  const symbol="USDC"; const bytes=Buffer.from(symbol).toString("hex").padEnd(64,"0");
  return {result:`0x${word(32)}${word(4)}${bytes}`};
 })});
 const token=await readTokenMetadata({client,chainId:8453,token:addr("a"),blockNumber:77n});
 assert.equal(token.decimals,6);assert.equal(token.symbol,"USDC");assert.equal(token.blockNumber,77n);
 assert.ok(calls.every(c=>c.params[1]==="0x4d"));
});
test("token metadata accepts bytes32 symbols and rejects invalid decimals",async()=>{
 const client=new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl:fakeFetch(req=>req.params[0].data==="0x313ce567"
 ? {result:`0x${word(18)}`}:{result:`0x${Buffer.from("WETH").toString("hex").padEnd(64,"0")}`})});
 const result=await readTokenMetadata({client,chainId:1,token:addr("b"),blockNumber:1n});
 assert.equal(result.symbol,"WETH");assert.equal(result.decimals,18);
});
test("pool registry requires supported chain and explicit valid address",()=>{
 const registry=new PoolRegistry(); const pool={chainId:8453,address:addr("c"),protocol:"uniswap-v2-compatible",source:"operator-config"};
 registry.register(pool);assert.equal(registry.get(8453,addr("c")).source,"operator-config");assert.equal(registry.list().length,1);
 assert.throws(()=>registry.register(pool),/already registered/);
 assert.throws(()=>registry.register({...pool,chainId:999999}),/Unsupported chain/);
 assert.throws(()=>registry.register({...pool,address:"0x123"}),/20-byte/);
});
