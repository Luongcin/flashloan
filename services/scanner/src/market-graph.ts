import type { Address, ChainId, Hex } from "../../../packages/domain/src/index.js";
import type { TokenMetadataSnapshot } from "./erc20-metadata.js";
import type { V2PoolSnapshot } from "./v2-pool-adapter.js";

export interface MarketEdge {
  chainId: ChainId;
  pool: Address;
  tokenIn: Address;
  tokenOut: Address;
  reserveIn: bigint;
  reserveOut: bigint;
  tokenInDecimals: number;
  tokenOutDecimals: number;
  tokenInSymbol?: string;
  tokenOutSymbol?: string;
  blockNumber: bigint;
  blockHash: Hex;
}
export interface MarketGraph {
  chainId: ChainId;
  blockNumber: bigint;
  blockHash: Hex;
  edges: readonly MarketEdge[];
  excludedPools: readonly { pool: Address; reason: string }[];
}
export interface CycleCandidate {
  chainId: ChainId;
  startToken: Address;
  edges: readonly MarketEdge[];
  blockNumber: bigint;
  blockHash: Hex;
}
function key(chainId:ChainId,address:Address):string{return chainId+":"+address.toLowerCase();}
function sameBlock(a:{chainId:ChainId;blockNumber:bigint;blockHash:Hex},b:{chainId:ChainId;blockNumber:bigint;blockHash:Hex}):boolean{
 return a.chainId===b.chainId&&a.blockNumber===b.blockNumber&&a.blockHash.toLowerCase()===b.blockHash.toLowerCase();
}

/** Build only from pool and token snapshots proven to describe the exact same chain block. */
export function buildMarketGraph(args:{
 chainId:ChainId; pools:readonly V2PoolSnapshot[]; tokens:readonly TokenMetadataSnapshot[];
}):MarketGraph{
 const tokenMap=new Map(args.tokens.filter(t=>t.chainId===args.chainId).map(t=>[key(t.chainId,t.token),t]));
 const edges:MarketEdge[]=[];
 const excludedPools:{pool:Address;reason:string}[]=[];
 const seenPools=new Set<string>();
 let graphBlock:{blockNumber:bigint;blockHash:Hex}|undefined;
 for(const pool of args.pools){
  if(pool.chainId!==args.chainId)continue;
  const poolKey=key(pool.chainId,pool.pool);
  if(seenPools.has(poolKey)){excludedPools.push({pool:pool.pool,reason:"duplicate_pool"});continue;}
  seenPools.add(poolKey);
  if(pool.reserve0<=0n||pool.reserve1<=0n){excludedPools.push({pool:pool.pool,reason:"empty_reserves"});continue;}
  if(!pool.provenance||pool.provenance.mode!=="live"||pool.provenance.chainId!==pool.chainId||
    pool.provenance.blockNumber!==pool.blockNumber||pool.provenance.blockHash.toLowerCase()!==pool.blockHash.toLowerCase()){
   excludedPools.push({pool:pool.pool,reason:"invalid_pool_provenance"});continue;
  }
  const t0=tokenMap.get(key(args.chainId,pool.token0)),t1=tokenMap.get(key(args.chainId,pool.token1));
  if(!t0||!t1){excludedPools.push({pool:pool.pool,reason:"missing_token_metadata"});continue;}
  const validTokenProvenance=(t:TokenMetadataSnapshot)=>t.provenance?.mode==="live"&&t.provenance.chainId===t.chainId&&t.provenance.blockNumber===t.blockNumber&&t.provenance.blockHash.toLowerCase()===t.blockHash.toLowerCase();
  if(!validTokenProvenance(t0)||!validTokenProvenance(t1)){excludedPools.push({pool:pool.pool,reason:"invalid_token_provenance"});continue;}
  if(!sameBlock(pool,t0)||!sameBlock(pool,t1)){
   excludedPools.push({pool:pool.pool,reason:"block_mismatch"});continue;
  }
  if(graphBlock&&(graphBlock.blockNumber!==pool.blockNumber||graphBlock.blockHash.toLowerCase()!==pool.blockHash.toLowerCase())){
   excludedPools.push({pool:pool.pool,reason:"graph_block_mismatch"});continue;
  }
  graphBlock={blockNumber:pool.blockNumber,blockHash:pool.blockHash};
  const common={chainId:pool.chainId,pool:pool.pool,blockNumber:pool.blockNumber,blockHash:pool.blockHash};
  edges.push({...common,tokenIn:pool.token0,tokenOut:pool.token1,reserveIn:pool.reserve0,reserveOut:pool.reserve1,
   tokenInDecimals:t0.decimals,tokenOutDecimals:t1.decimals,...(t0.symbol?{tokenInSymbol:t0.symbol}:{}),...(t1.symbol?{tokenOutSymbol:t1.symbol}:{})});
  edges.push({...common,tokenIn:pool.token1,tokenOut:pool.token0,reserveIn:pool.reserve1,reserveOut:pool.reserve0,
   tokenInDecimals:t1.decimals,tokenOutDecimals:t0.decimals,...(t1.symbol?{tokenInSymbol:t1.symbol}:{}),...(t0.symbol?{tokenOutSymbol:t0.symbol}:{})});
 }
 edges.sort((a,b)=>a.pool.toLowerCase().localeCompare(b.pool.toLowerCase())||a.tokenIn.toLowerCase().localeCompare(b.tokenIn.toLowerCase()));
 return {chainId:args.chainId,blockNumber:graphBlock?.blockNumber??0n,blockHash:graphBlock?.blockHash??"0x"+"0".repeat(64) as Hex,edges,excludedPools};
}

/** Enumerate simple directed cycles only; this is topology discovery, not a profitability claim. */
export function discoverCycles(graph:MarketGraph,maxHops=3):CycleCandidate[]{
 if(!Number.isInteger(maxHops)||maxHops<2||maxHops>6)throw new RangeError("maxHops must be an integer from 2 to 6");
 const adjacency=new Map<string,MarketEdge[]>();
 for(const edge of graph.edges){const k=edge.tokenIn.toLowerCase();const list=adjacency.get(k)??[];list.push(edge);adjacency.set(k,list);}
 const starts=[...adjacency.keys()].sort();
 const found=new Map<string,CycleCandidate>();
 for(const start of starts){
  const walk=(token:string,path:MarketEdge[],usedPools:Set<string>,usedTokens:Set<string>)=>{
   if(path.length>=maxHops)return;
   for(const edge of adjacency.get(token)??[]){
    const pool=edge.pool.toLowerCase(),next=edge.tokenOut.toLowerCase();
    if(usedPools.has(pool))continue;
    const nextPath=[...path,edge];
    if(next===start&&nextPath.length>=2){
     const signatures=nextPath.map(e=>e.pool.toLowerCase()+":"+e.tokenIn.toLowerCase()+">"+e.tokenOut.toLowerCase());
     const rotations=signatures.map((_,i)=>signatures.slice(i).concat(signatures.slice(0,i)).join("|"));
     const id=rotations.sort()[0]!;
     if(!found.has(id))found.set(id,{chainId:graph.chainId,startToken:nextPath[0]!.tokenIn,edges:nextPath,blockNumber:graph.blockNumber,blockHash:graph.blockHash});
     continue;
    }
    if(usedTokens.has(next))continue;
    const nextPools=new Set(usedPools);nextPools.add(pool);
    const nextTokens=new Set(usedTokens);nextTokens.add(next);
    walk(next,nextPath,nextPools,nextTokens);
   }
  };
  walk(start,[],new Set(),new Set([start]));
 }
 return [...found.values()].sort((a,b)=>a.edges.length-b.edges.length||a.startToken.toLowerCase().localeCompare(b.startToken.toLowerCase()));
}
