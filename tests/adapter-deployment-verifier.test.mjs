import test from "node:test";
import assert from "node:assert/strict";
import { verifyAdapterDeployment } from "../dist/services/scanner/src/adapter-deployment-verifier.js";
import { functionSelector } from "../dist/services/scanner/src/v2-strategy-encoder.js";

const A="0x1111111111111111111111111111111111111111";
const P="0x2222222222222222222222222222222222222222";
const R="0x3333333333333333333333333333333333333333";
const O="0x4444444444444444444444444444444444444444";
const H="0x"+"ab".repeat(32);
const word=(a)=>"0x"+a.slice(2).toLowerCase().padStart(64,"0");
function rpc({chain=1,missing=[]}={}) {
 const calls=[];
 return {
  calls,
  async getChainId(){return chain;}, async getBlockNumber(){return 100n;},
  async getBlockByNumber(){return {number:100n,hash:H,timestamp:1n};},
  async getCode(address){return missing.includes(address.toLowerCase())?"0x":"0x60016000";},
  async ethCall(to,data){
   calls.push(data);
   const mapping={
    [functionSelector("owner()")]:word(O),
    [functionSelector("pool()")]:word(P),
    [functionSelector("receiver()")]:word(R),
   };
   return mapping[data] ?? "0x";
  },
 };
}
const request={chainId:1,protocol:"aave_v3",providerAddress:P,adapterAddress:A,receiverAddress:R,ownerAddress:O,blockNumber:100n};

test("verifies pinned adapter/provider/receiver code and immutable bindings without enabling execution",async()=>{
 const result=await verifyAdapterDeployment(request,rpc());
 assert.equal(result.status,"verified_for_fork_testing");
 assert.equal(result.adapterCodePresent,true);
 assert.equal(result.providerBindingMatches,true);
 assert.equal(result.receiverBindingMatches,true);
 assert.equal(result.callbackAbiReviewed,false);
 assert.equal(result.forkTestRequired,true);
 assert.equal(result.auditRequired,true);
 assert.equal(result.executionEligible,false);
});

test("rejects missing code and binding mismatch",async()=>{
 const client=rpc({missing:[R]});
 const original=client.ethCall;
 client.ethCall=async(to,data)=>data===functionSelector("receiver()")?word(P):original(to,data);
 const result=await verifyAdapterDeployment(request,client);
 assert.equal(result.status,"rejected");
 assert.ok(result.reasons.includes("receiver_code_missing"));
 assert.ok(result.reasons.includes("receiver_binding_mismatch"));
 assert.equal(result.executionEligible,false);
});

test("rejects a chain mismatch",async()=>{
 const result=await verifyAdapterDeployment(request,rpc({chain:8453}));
 assert.equal(result.status,"rejected");
 assert.ok(result.reasons.includes("chain_mismatch"));
});
