import type { Address, ChainId, Hex } from "../../../packages/domain/src/index.js";
import { ReadOnlyRpcClient } from "./rpc-client.js";
import { PoolRegistry, type RegisteredPool } from "./pool-registry.js";
import { readV2PoolSnapshot, type V2PoolSnapshot } from "./v2-pool-adapter.js";
import { readErc20Metadata, type TokenMetadataSnapshot } from "./erc20-metadata.js";
import { buildMarketGraph, discoverCycles, type MarketGraph, type CycleCandidate } from "./market-graph.js";

export interface MarketSnapshotFailure {
  scope: "pool" | "token";
  address: Address;
  code: string;
}
export interface LiveMarketSnapshot {
  chainId: ChainId;
  blockNumber: bigint;
  blockHash: Hex;
  blockTimestamp: bigint;
  observedAt: number;
  retrievedAt: number;
  pools: readonly V2PoolSnapshot[];
  tokens: readonly TokenMetadataSnapshot[];
  failures: readonly MarketSnapshotFailure[];
  graph: MarketGraph;
  cycles: readonly CycleCandidate[];
  executionEnabled: false;
}
export interface MarketSnapshotOptions {
  chainId: ChainId;
  registry: PoolRegistry;
  rpc: ReadOnlyRpcClient;
  concurrency?: number;
  maxHops?: number;
  now?: () => number;
}
async function mapLimit<T,R>(items:readonly T[],limit:number,fn:(item:T)=>Promise<R>):Promise<R[]>{
 const results=new Array<R>(items.length);let cursor=0;
 async function worker():Promise<void>{
  while(true){const index=cursor++;if(index>=items.length)return;results[index]=await fn(items[index]!);}
 }
 await Promise.all(Array.from({length:Math.min(limit,items.length)},()=>worker()));
 return results;
}
function errorCode(error:unknown):string{
 if(error instanceof Error&&/timeout/i.test(error.message))return "RPC_TIMEOUT";
 if(error instanceof Error&&/HTTP status/i.test(error.message))return "RPC_HTTP_ERROR";
 if(error instanceof Error&&/chain/i.test(error.message))return "CHAIN_MISMATCH";
 if(error instanceof Error&&/Malformed|Invalid|ABI/i.test(error.message))return "INVALID_ONCHAIN_DATA";
 return "ONCHAIN_READ_FAILED";
}

/**
 * Build a reproducible market snapshot from explicitly registered V2-compatible
 * pools. All pool/token reads are pinned to one block and the block hash is
 * checked again after collection to detect a reorg. No addresses are guessed.
 */
export async function collectLiveMarketSnapshot(options:MarketSnapshotOptions):Promise<LiveMarketSnapshot>{
 const concurrency=options.concurrency??4;
 if(!Number.isInteger(concurrency)||concurrency<1||concurrency>16)throw new RangeError("concurrency must be an integer from 1 to 16");
 const maxHops=options.maxHops??3;
 if(!Number.isInteger(maxHops)||maxHops<2||maxHops>6)throw new RangeError("maxHops must be an integer from 2 to 6");
 const now=options.now??Date.now;
 const actualChain=await options.rpc.getChainId();
 if(actualChain!==options.chainId)throw new Error("RPC chain does not match requested market snapshot");
 const initialBlock=await options.rpc.getBlockByNumber("latest");
 if(!initialBlock)throw new Error("Latest block is unavailable");
 const registered=options.registry.list(options.chainId);
 const failures:MarketSnapshotFailure[]=[];
 const poolResults=await mapLimit(registered,concurrency,async(pool:RegisteredPool)=>{
  try{return await readV2PoolSnapshot({client:options.rpc,chainId:options.chainId,pool:pool.address,source:pool.source,blockNumber:initialBlock.number,now});}
  catch(error){failures.push({scope:"pool",address:pool.address,code:errorCode(error)});return null;}
 });
 const pools=poolResults.filter((item):item is V2PoolSnapshot=>item!==null);
 const tokenAddresses=[...new Map(pools.flatMap(pool=>[pool.token0,pool.token1]).map(token=>[token.toLowerCase(),token])).values()];
 const tokenResults=await mapLimit(tokenAddresses,concurrency,async(token:Address)=>{
  try{return await readErc20Metadata({client:options.rpc,chainId:options.chainId,token,source:"market-snapshot-rpc",blockNumber:initialBlock.number,now});}
  catch(error){failures.push({scope:"token",address:token,code:errorCode(error)});return null;}
 });
 const tokens=tokenResults.filter((item):item is TokenMetadataSnapshot=>item!==null);
 const finalBlock=await options.rpc.getBlockByNumber(initialBlock.number);
 if(!finalBlock||finalBlock.hash.toLowerCase()!==initialBlock.hash.toLowerCase()){
  throw new Error("MARKET_SNAPSHOT_REORG_DETECTED");
 }
 const graph=buildMarketGraph({chainId:options.chainId,pools,tokens});
 const cycles=discoverCycles(graph,maxHops);
 const retrievedAt=now();
 const observedAt=Number(initialBlock.timestamp)*1000;
 if(!Number.isSafeInteger(observedAt)||observedAt<=0||retrievedAt<observedAt)throw new Error("Invalid market snapshot timestamps");
 failures.sort((a,b)=>a.scope.localeCompare(b.scope)||a.address.toLowerCase().localeCompare(b.address.toLowerCase()));
 return {chainId:options.chainId,blockNumber:initialBlock.number,blockHash:initialBlock.hash,
  blockTimestamp:initialBlock.timestamp,observedAt,retrievedAt,pools,tokens,failures,graph,cycles,executionEnabled:false};
}
