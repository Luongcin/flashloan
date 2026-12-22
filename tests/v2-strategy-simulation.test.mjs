import test from "node:test";
import assert from "node:assert/strict";
import { ReadOnlyRpcClient } from "../dist/services/scanner/src/rpc-client.js";
import { simulateV2FlashloanStrategy } from "../dist/services/scanner/src/v2-strategy-simulation.js";

const A="0x0000000000000000000000000000000000000001";
const B="0x0000000000000000000000000000000000000002";
const OWNER="0x0000000000000000000000000000000000000009";
const RECEIVER="0x0000000000000000000000000000000000000010";
const ROUTER_A="0x0000000000000000000000000000000000000011";
const ROUTER_B="0x0000000000000000000000000000000000000012";
const FACTORY="0x0000000000000000000000000000000000000022";
const POOL="0x0000000000000000000000000000000000000033";
const HASH="0x"+"a".repeat(64);
const BLOCK=77n;
const TIMESTAMP=1_800_000_000n;
const steps=[
 {router:ROUTER_A,path:[A,B],minAmountOut:110n},
 {router:ROUTER_B,path:[B,A],minAmountOut:121n}
];
const word=(a)=>"0x"+"0".repeat(24)+a.slice(2).toLowerCase();
const deployments=[ROUTER_A,ROUTER_B].map((router,index)=>({
 id:"v2-router-"+index,chainId:1,protocol:"test-v2",router,factory:FACTORY,
 sourceUrl:"https://example.org/deployments",sourceCheckedAt:"2026-12-22",
 status:"operator_supplied_official_source",executionEligible:false
}));
const routerSteps=steps.map((step,index)=>({deployment:deployments[index],pools:[POOL],path:step.path}));

function makeFetch({chain="0x1",revert=false,changeHash=false}={}) {
 const methods=[];
 let blockReads=0;
 return {
  methods,
  fetchImpl:async (_url,init)=>{
   const req=JSON.parse(init.body);methods.push(req);
   let result,error;
   if(req.method==="eth_chainId")result=chain;
   else if(req.method==="eth_getBlockByNumber"){
    blockReads++;
    result={number:"0x4d",hash:changeHash&&blockReads>1?"0x"+"b".repeat(64):HASH,timestamp:"0x"+TIMESTAMP.toString(16)};
   } else if(req.method==="eth_getCode")result="0x60006000";
   else if(req.method==="eth_call"){
    const data=req.params[0].data;
    if(revert && data!=="0xc45a0155" && data!=="0x0dfe1681" && data!=="0xd21220a7" && !data.startsWith("0xe6a43905"))error={code:3,message:"execution reverted"};
    else if(data==="0xc45a0155")result=word(FACTORY);
    else if(data.startsWith("0xe6a43905"))result=word(POOL);
    else if(data==="0x0dfe1681")result=word(A);
    else if(data==="0xd21220a7")result=word(B);
    else result="0x";
   } else if(req.method==="eth_estimateGas")result="0x30d40";
   else throw new Error("unexpected method "+req.method);
   return new Response(JSON.stringify({jsonrpc:"2.0",id:req.id,...(error?{error}:{result})}),{
    status:200,headers:{"content-type":"application/json"}
   });
  }
 };
}

function request(rpc,extra={}) {
 return {chainId:1,from:OWNER,receiver:RECEIVER,asset:A,amount:100n,
  blockNumber:BLOCK,steps,routerSteps,rpc,...extra};
}

test("verifies every router pool before simulating the complete receiver call at one pinned block",async()=>{
 const stub=makeFetch();
 const rpc=new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl:stub.fetchImpl});
 const result=await simulateV2FlashloanStrategy(request(rpc,{now:()=>1_800_000_000_000}));
 assert.equal(result.status,"simulated");
 if(result.status!=="simulated")return;
 assert.equal(result.receiver,RECEIVER);
 assert.equal(result.blockNumber,BLOCK);
 assert.equal(result.blockHash,HASH);
 assert.equal(result.estimatedGas,200_000n);
 assert.equal(result.executionEnabled,false);
 const calls=stub.methods.filter(x=>x.method==="eth_call");
 const call=calls.find(x=>x.params[0].data===result.calldata);
 assert.ok(call);
 assert.equal(call.params[0].from,OWNER);
 assert.equal(call.params[0].to,RECEIVER);
 assert.equal(call.params[1],"0x4d");
 assert.equal(calls.filter(x=>x.params[0].data==="0xc45a0155").length,2);
 assert.equal(stub.methods.some(x=>x.method==="eth_estimateGas"),true);
});

test("rejects wrong chain before router verification or simulation",async()=>{
 const stub=makeFetch({chain:"0x2105"});
 const rpc=new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl:stub.fetchImpl});
 const result=await simulateV2FlashloanStrategy(request(rpc));
 assert.equal(result.status,"rejected");
 if(result.status==="rejected")assert.deepEqual(result.reasonCodes,["SIMULATION_CHAIN_MISMATCH"]);
 assert.deepEqual(stub.methods.map(x=>x.method),["eth_chainId"]);
});

test("rejects a reverting receiver call and a changed pinned block",async()=>{
 const reverted=makeFetch({revert:true});
 const rpc1=new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl:reverted.fetchImpl});
 const failed=await simulateV2FlashloanStrategy(request(rpc1));
 assert.equal(failed.status,"rejected");
 if(failed.status==="rejected")assert.deepEqual(failed.reasonCodes,["SIMULATION_CALL_REVERTED"]);

 const reorg=makeFetch({changeHash:true});
 const rpc2=new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl:reorg.fetchImpl});
 const changed=await simulateV2FlashloanStrategy(request(rpc2));
 assert.equal(changed.status,"rejected");
 if(changed.status==="rejected")assert.ok(changed.reasonCodes.includes("ROUTER_VERIFICATION_REORG_DETECTED") || changed.reasonCodes.includes("ROUTER_VERIFICATION_BLOCK_MISMATCH") || changed.reasonCodes.includes("SIMULATION_BLOCK_HASH_CHANGED"));
});

test("rejects router/pool verification failure before calling the receiver",async()=>{
 const stub=makeFetch();
 const badFetch=async(url,init)=>{
  const req=JSON.parse(init.body);
  if(req.method==="eth_call" && req.params[0].data==="0xc45a0155"){
   return new Response(JSON.stringify({jsonrpc:"2.0",id:req.id,result:word(A)}),{status:200,headers:{"content-type":"application/json"}});
  }
  return stub.fetchImpl(url,init);
 };
 const rpc=new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl:badFetch});
 const result=await simulateV2FlashloanStrategy(request(rpc));
 assert.equal(result.status,"rejected");
 if(result.status==="rejected")assert.deepEqual(result.reasonCodes,["ROUTER_FACTORY_MISMATCH"]);
 assert.equal(stub.methods.some(x=>x.method==="eth_estimateGas"),false);
});

test("rejects missing router verification metadata and mismatched route config",async()=>{
 const stub=makeFetch();
 const rpc=new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl:stub.fetchImpl});
 const missing=await simulateV2FlashloanStrategy(request(rpc,{routerSteps:[]}));
 assert.equal(missing.status,"rejected");
 if(missing.status==="rejected")assert.deepEqual(missing.reasonCodes,["ROUTER_STEP_COUNT_MISMATCH"]);
 const mismatched=await simulateV2FlashloanStrategy(request(rpc,{routerSteps:routerSteps.map((x,i)=>i===0?{...x,path:[B,A]}:x)}));
 assert.equal(mismatched.status,"rejected");
 if(mismatched.status==="rejected")assert.deepEqual(mismatched.reasonCodes,["ROUTER_STEP_CONFIGURATION_MISMATCH"]);
});
