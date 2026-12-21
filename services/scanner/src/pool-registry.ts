import type { Address, ChainId } from "../../../packages/domain/src/index.js";
import { CHAIN_REGISTRY } from "../../../packages/chains/src/registry.js";
export interface RegisteredPool { chainId:ChainId; address:Address; protocol:"uniswap-v2-compatible"; source:string; }
const ADDRESS_RE=/^0x[0-9a-fA-F]{40}$/;
/** Explicit operator-supplied pool allowlist. It never invents or discovers addresses. */
export class PoolRegistry {
 private readonly pools=new Map<string,RegisteredPool>();
 register(pool:RegisteredPool):void {
  if(!CHAIN_REGISTRY.some((chain)=>chain.chainId===pool.chainId))throw new Error("Unsupported chain");
  if(!ADDRESS_RE.test(pool.address))throw new TypeError("Pool address must be a 20-byte address");
  if(!pool.source.trim())throw new TypeError("Pool source is required");
  const key=`${pool.chainId}:${pool.address.toLowerCase()}`;
  if(this.pools.has(key))throw new Error("Pool already registered");
  this.pools.set(key,Object.freeze({...pool}));
 }
 get(chainId:ChainId,address:Address):RegisteredPool|undefined{return this.pools.get(`${chainId}:${address.toLowerCase()}`);}
 list(chainId?:ChainId):readonly RegisteredPool[]{return [...this.pools.values()].filter((p)=>chainId===undefined||p.chainId===chainId);}
}
