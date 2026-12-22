import test from "node:test";
import assert from "node:assert/strict";
import { verifyV2RouterPoolCompatibility } from "../dist/services/scanner/src/v2-router-registry.js";

const A="0x0000000000000000000000000000000000000001";
const B="0x0000000000000000000000000000000000000002";
const R="0x0000000000000000000000000000000000000011";
const F="0x0000000000000000000000000000000000000022";
const P="0x0000000000000000000000000000000000000033";
const H="0x"+"ab".repeat(32);
const deployment={id:"test-v2-router",chainId:1,protocol:"test-v2",router:R,factory:F,sourceUrl:"https://example.org/deployments",sourceCheckedAt:"2026-12-22",status:"operator_supplied_official_source",executionEligible:false};
const word=(a)=>"0x"+"0".repeat(24)+a.slice(2).toLowerCase();
function rpc(overrides={}) {
 const calls=[];
 return {calls,
  getChainId:async()=>1,
  getBlockByNumber:async()=>({number:100n,hash:H,timestamp:1n}),
  getCode:async(a)=>overrides.code?.[a.toLowerCase()]??"0x60006000",
  ethCall:async(to,data)=> {
   calls.push({to,data});
   if(data==="0xc45a0155") return word(F);
   if(data.startsWith("0xe6a43905")) return word(P);
   if(data==="0x0dfe1681") return word(A);
   if(data==="0xd21220a7") return word(B);
   return "0x";
  },...overrides};
}
test("verifies deployed router, factory, pool and token linkage at one block",async()=>{
 const client=rpc();
 const result=await verifyV2RouterPoolCompatibility({deployment,pool:P,token0:A,token1:B,rpc:client});
 assert.equal(result.routerFactoryMatches,true);
 assert.equal(result.factoryPairMatches,true);
 assert.equal(result.executionEligible,false);
 assert.equal(result.blockNumber,100n);
 assert.equal(client.calls.length,4);
});
test("rejects wrong chain and missing router bytecode",async()=>{
 await assert.rejects(()=>verifyV2RouterPoolCompatibility({deployment,pool:P,token0:A,token1:B,rpc:rpc({getChainId:async()=>8453})}),/chain mismatch/);
 await assert.rejects(()=>verifyV2RouterPoolCompatibility({deployment,pool:P,token0:A,token1:B,rpc:rpc({code:{[R.toLowerCase()]:"0x"}})}),/ROUTER_HAS_NO_CODE/);
});
test("rejects router/factory mismatch and pool-token mismatch",async()=>{
 const badRouter=rpc({ethCall:async(_to,data)=>data==="0xc45a0155"?word(A):data.startsWith("0xe6a43905")?word(P):data==="0x0dfe1681"?word(A):word(B)});
 await assert.rejects(()=>verifyV2RouterPoolCompatibility({deployment,pool:P,token0:A,token1:B,rpc:badRouter}),/ROUTER_FACTORY_MISMATCH/);
 const badPool=rpc({ethCall:async(_to,data)=>data==="0xc45a0155"?word(F):data.startsWith("0xe6a43905")?word(P):data==="0x0dfe1681"?word(B):word(A)});
 await assert.rejects(()=>verifyV2RouterPoolCompatibility({deployment,pool:P,token0:A,token1:B,rpc:badPool}),/POOL_TOKEN_MISMATCH/);
});
test("rejects reorg and malformed deployment metadata",async()=>{
 let reads=0; const reorg=rpc({getBlockByNumber:async()=>({number:100n,hash:++reads===1?H:"0x"+"cd".repeat(32),timestamp:1n})});
 await assert.rejects(()=>verifyV2RouterPoolCompatibility({deployment,pool:P,token0:A,token1:B,rpc:reorg}),/REORG_DETECTED/);
 await assert.rejects(()=>verifyV2RouterPoolCompatibility({deployment:{...deployment,sourceUrl:"http://bad"},pool:P,token0:A,token1:B,rpc:rpc()}),/HTTPS source URL/);
});

import { verifyV2StrategyRoute } from "../dist/services/scanner/src/v2-router-registry.js";
test("verifies every adjacent pool in a multi-hop strategy route",async()=>{
 const result=await verifyV2StrategyRoute({chainId:1,rpc:rpc(),steps:[
  {deployment,pools:[P],path:[A,B]},
  {deployment,pools:[P],path:[B,A]}
 ]});
 assert.equal(result.verifications.length,2);
 assert.equal(result.executionEligible,false);
});
test("rejects incomplete pool mapping and cross-chain router entries",async()=>{
 await assert.rejects(()=>verifyV2StrategyRoute({chainId:1,rpc:rpc(),steps:[
  {deployment,pools:[],path:[A,B]},
  {deployment,pools:[P],path:[B,A]}
 ]}),/POOL_PATH_LENGTH_MISMATCH/);
 await assert.rejects(()=>verifyV2StrategyRoute({chainId:1,rpc:rpc(),steps:[
  {deployment:{...deployment,chainId:8453},pools:[P],path:[A,B]},
  {deployment,pools:[P],path:[B,A]}
 ]}),/ROUTER_CHAIN_MISMATCH/);
});
