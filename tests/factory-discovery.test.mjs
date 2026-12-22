import test from "node:test";
import assert from "node:assert/strict";
import { ReadOnlyRpcClient } from "../dist/services/scanner/src/rpc-client.js";
import { PoolRegistry } from "../dist/services/scanner/src/pool-registry.js";
import { discoverV2FactoryPairs } from "../dist/services/scanner/src/factory-discovery.js";

const factory = "0x00000000000000000000000000000000000000f0";
const token0 = "0x0000000000000000000000000000000000000001";
const token1 = "0x0000000000000000000000000000000000000002";
const pair = "0x00000000000000000000000000000000000000a0";
const hash = "0x" + "c".repeat(64);
const topic = "0x0d3648bd0f6ba80134a33ba9275ac585d9d315f0ad8355cddefde31afa28d0e9";
const aw = a => a.slice(2).toLowerCase().padStart(64, "0");
const word = n => BigInt(n).toString(16).padStart(64, "0");
function makeRpc({ chain = 1, reorg = false, logs } = {}) {
 const calls = [];
 const fetchImpl = async (_url, init) => {
  const req = JSON.parse(init.body); calls.push(req);
  let result;
  if (req.method === "eth_chainId") result = "0x" + chain.toString(16);
  else if (req.method === "eth_blockNumber") result = "0x100";
  else if (req.method === "eth_getBlockByNumber") result = { number: req.params[0], hash: reorg && req.params[0] !== "latest" && calls.filter(x=>x.method==="eth_getBlockByNumber").length > 1 ? "0x" + "d".repeat(64) : hash, timestamp: "0x65000000" };
  else if (req.method === "eth_getCode") result = "0x60016000";
  else if (req.method === "eth_getLogs") result = logs ?? [{ topics:[topic,"0x"+aw(token0),"0x"+aw(token1)],data:"0x"+aw(pair)+word(5),blockNumber:"0x80",transactionHash:hash }];
  else if (req.method === "eth_call") result = "0x"+aw(pair);
  else throw new Error("unexpected "+req.method);
  return new Response(JSON.stringify({jsonrpc:"2.0",id:req.id,result}),{status:200});
 };
 return { rpc:new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl}), calls };
}
const config = {chainId:1,factory,source:"official-uniswap-v2-factory",fromBlock:1n,chunkSize:32,maxBlocks:1000};
test("discovers, verifies and registers PairCreated logs in bounded chunks",async()=>{
 const {rpc,calls}=makeRpc();
 const registry=new PoolRegistry();
 const result=await discoverV2FactoryPairs({config,rpc,registry});
 assert.equal(result.discovered.length,1);
 assert.deepEqual(result.registered,[pair]);
 assert.equal(registry.list(1).length,1);
 assert.equal(result.executionEnabled,false);
 assert.ok(calls.filter(x=>x.method==="eth_getLogs").length>1);
 assert.ok(calls.filter(x=>x.method==="eth_call").every(x=>x.params[1]==="0x100"));
});
test("rejects wrong chain, unbounded range and missing factory code",async()=>{
 await assert.rejects(discoverV2FactoryPairs({config,rpc:makeRpc({chain:8453}).rpc,registry:new PoolRegistry()}),/chain/);
 await assert.rejects(discoverV2FactoryPairs({config:{...config,fromBlock:0n,maxBlocks:10},rpc:makeRpc().rpc,registry:new PoolRegistry()}),/maxBlocks/);
 const noCode=makeRpc();
 noCode.rpc=new ReadOnlyRpcClient({url:"https://rpc.example",fetchImpl:async(_u,init)=>{
  const req=JSON.parse(init.body);let result=req.method==="eth_chainId"?"0x1":req.method==="eth_blockNumber"?"0x100":req.method==="eth_getBlockByNumber"?{number:"0x100",hash,timestamp:"0x1"}:req.method==="eth_getCode"?"0x":"0x";
  return new Response(JSON.stringify({jsonrpc:"2.0",id:req.id,result}),{status:200});
 }});
 await assert.rejects(discoverV2FactoryPairs({config,rpc:noCode.rpc,registry:new PoolRegistry()}),/no bytecode/);
});
test("enforces pair allowlist and denylist and rejects reorg",async()=>{
 const {rpc}=makeRpc();
 const allow=await discoverV2FactoryPairs({config:{...config,allowlist:[]},rpc,registry:new PoolRegistry()});
 assert.equal(allow.discovered.length,1);
 const denied=await discoverV2FactoryPairs({config:{...config,denylist:[pair]},rpc:makeRpc().rpc,registry:new PoolRegistry()});
 assert.equal(denied.discovered.length,0);
 assert.equal(denied.skipped[0].reason,"DENYLISTED");
 await assert.rejects(discoverV2FactoryPairs({config,rpc:makeRpc({reorg:true}).rpc,registry:new PoolRegistry()}),/REORG/);
});
