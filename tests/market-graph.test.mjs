import test from "node:test";
import assert from "node:assert/strict";
import { buildMarketGraph, discoverCycles } from "../dist/services/scanner/src/market-graph.js";
const hash="0x"+"a".repeat(64);
const addr=n=>"0x"+n.toString(16).padStart(40,"0");
function pool(n,a,b){return {protocol:"uniswap-v2-compatible",chainId:1,pool:addr(n),token0:addr(a),token1:addr(b),reserve0:1000n,reserve1:2000n,blockNumber:100n,blockHash:hash,observedAt:100000,retrievedAt:101000,provenance:{chainId:1,blockNumber:100n,blockHash:hash,observedAt:100000,retrievedAt:101000,source:"fixture-rpc",mode:"live"}};}
function token(n){return {chainId:1,token:addr(n),decimals:18,symbol:"T"+n,blockNumber:100n,blockHash:hash,observedAt:100000,retrievedAt:101000,provenance:{chainId:1,blockNumber:100n,blockHash:hash,observedAt:100000,retrievedAt:101000,source:"fixture-rpc",mode:"live"}};}
test("builds directed graph and discovers a two-pool cycle",()=>{
 const graph=buildMarketGraph({chainId:1,pools:[pool(11,1,2),pool(12,2,1)],tokens:[token(1),token(2)]});
 assert.equal(graph.edges.length,4);
 const cycles=discoverCycles(graph,2);
 assert.equal(cycles.length,2);
 assert.equal(cycles[0].edges.length,2);
});
test("excludes pools with token metadata from a different block",()=>{
 const stale={...token(2),blockNumber:99n,provenance:{...token(2).provenance,blockNumber:99n}};
 const graph=buildMarketGraph({chainId:1,pools:[pool(11,1,2)],tokens:[token(1),stale]});
 assert.equal(graph.edges.length,0);
 assert.equal(graph.excludedPools[0].reason,"block_mismatch");
});
test("does not reuse a pool within a cycle and validates hop bound",()=>{
 const graph=buildMarketGraph({chainId:1,pools:[pool(11,1,2)],tokens:[token(1),token(2)]});
 assert.equal(discoverCycles(graph,3).length,0);
 assert.throws(()=>discoverCycles(graph,1),RangeError);
});
