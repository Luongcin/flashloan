import test from "node:test";
import assert from "node:assert/strict";
import { encodeV2StrategyData } from "../dist/services/scanner/src/v2-strategy-encoder.js";

const A="0x0000000000000000000000000000000000000001";
const B="0x0000000000000000000000000000000000000002";
const C="0x0000000000000000000000000000000000000003";
const R1="0x0000000000000000000000000000000000000011";
const R2="0x0000000000000000000000000000000000000012";
const request={
 asset:A,currentTimestamp:1_800_000_000n,deadline:1_800_000_060n,
 steps:[
  {router:R1,path:[A,B],minAmountOut:110n},
  {router:R2,path:[B,A],minAmountOut:121n}
 ]
};
const word=(hex,index)=>BigInt("0x"+hex.slice(2+index*64,2+(index+1)*64));

test("encodes StrategyData tuple and dynamic SwapStep array with ABI-correct offsets",()=>{
 const result=encodeV2StrategyData(request);
 const hex=result.strategyData;
 assert.equal(hex.slice(0,2),"0x");
 assert.equal(word(hex,0),request.deadline);
 assert.equal(word(hex,1),64n);
 assert.equal(word(hex,2),2n);
 assert.equal(word(hex,3),64n);
 assert.equal(word(hex,4),256n);
 // First tuple begins at byte 3 + 2*2 words + offset 64 = byte 160.
 assert.equal(hex.slice(2+5*64,2+6*64).slice(24).toLowerCase(),R1.slice(2).toLowerCase());
 assert.equal(word(hex,6),96n);
 assert.equal(word(hex,7),110n);
 assert.equal(word(hex,8),2n);
 assert.equal(hex.slice(2+9*64+24,2+10*64).toLowerCase(),A.slice(2).toLowerCase());
 assert.equal(hex.slice(2+10*64+24,2+11*64).toLowerCase(),B.slice(2).toLowerCase());
 // Second tuple begins after the first six-word tuple.
 assert.equal(hex.slice(2+11*64,2+12*64).slice(24).toLowerCase(),R2.slice(2).toLowerCase());
 assert.equal(word(hex,12),96n);
 assert.equal(word(hex,13),121n);
 assert.equal(word(hex,14),2n);
 assert.equal(result.stepCount,2);
 assert.equal(result.executionEnabled,false);
});

test("accepts a bounded closed route with three steps",()=>{
 const result=encodeV2StrategyData({...request,steps:[
  {router:R1,path:[A,B],minAmountOut:110n},
  {router:R2,path:[B,C],minAmountOut:120n},
  {router:R1,path:[C,A],minAmountOut:130n}
 ]});
 assert.equal(result.stepCount,3);
});

test("rejects open routes, disconnected steps, repeated path tokens and invalid bounds",()=>{
 assert.throws(()=>encodeV2StrategyData({...request,steps:[
  {router:R1,path:[A,B],minAmountOut:1n},{router:R2,path:[B,C],minAmountOut:1n}
 ]}),/close in the borrowed asset/);
 assert.throws(()=>encodeV2StrategyData({...request,steps:[
  {router:R1,path:[A,B],minAmountOut:1n},{router:R2,path:[C,A],minAmountOut:1n}
 ]}),/does not match previous output/);
 assert.throws(()=>encodeV2StrategyData({...request,steps:[
  {router:R1,path:[A,B,A],minAmountOut:1n},{router:R2,path:[A,B],minAmountOut:1n}
 ]}),/Repeated token/);
 assert.throws(()=>encodeV2StrategyData({...request,steps:[
  {router:R1,path:[A,B],minAmountOut:0n},{router:R2,path:[B,A],minAmountOut:1n}
 ]}),/minAmountOut/);
 assert.throws(()=>encodeV2StrategyData({...request,deadline:request.currentTimestamp+301n}),/300 seconds/);
 assert.throws(()=>encodeV2StrategyData({...request,steps:[request.steps[0]]}),/between 2 and 4/);
});
