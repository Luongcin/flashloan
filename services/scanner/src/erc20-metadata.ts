import type { Address, ChainId, DataProvenance, Hex } from "../../../packages/domain/src/index.js";
import { ReadOnlyRpcClient } from "./rpc-client.js";

export interface TokenMetadataSnapshot {
  chainId: ChainId;
  token: Address;
  decimals: number;
  symbol?: string;
  blockNumber: bigint;
  blockHash: Hex;
  observedAt: number;
  retrievedAt: number;
  provenance: DataProvenance;
}
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const WORD_RE = /^[0-9a-fA-F]{64}$/;
function decodeWords(data: Hex): string[] {
  const body = data.slice(2);
  if (!body || body.length % 64 !== 0) throw new Error("Malformed ABI return data");
  const out: string[] = [];
  for (let i=0;i<body.length;i+=64) out.push(body.slice(i,i+64));
  if (out.some(w=>!WORD_RE.test(w))) throw new Error("Malformed ABI word");
  return out;
}
function decodeDecimals(data: Hex): number {
  const words=decodeWords(data);
  if(words.length!==1) throw new Error("decimals() must return one ABI word");
  const value=BigInt("0x"+words[0]);
  if(value>255n) throw new Error("ERC-20 decimals exceeds uint8");
  return Number(value);
}
function decodeSymbol(data: Hex): string | undefined {
  const words=decodeWords(data);
  let bytes: Uint8Array;
  if(words.length===1) {
    // Some legacy tokens return bytes32 instead of the standard dynamic string.
    const raw=words[0]!;
    const zero=raw.indexOf("00");
    const hex=zero>=0?raw.slice(0,zero):raw;
    bytes=Uint8Array.from(hex.match(/.{2}/g)??[],v=>parseInt(v,16));
  } else {
    if(words.length<2) throw new Error("Invalid symbol() ABI response");
    const offset=BigInt("0x"+words[0]!);
    if(offset!==32n) throw new Error("Unsupported symbol() ABI offset");
    const length=BigInt("0x"+words[1]!);
    if(length>256n) throw new Error("Token symbol exceeds 256 bytes");
    const body=data.slice(2+128);
    const byteLength=Number(length)*2;
    if(body.length<byteLength) throw new Error("Truncated token symbol");
    const hex=body.slice(0,byteLength);
    bytes=Uint8Array.from(hex.match(/.{2}/g)??[],v=>parseInt(v,16));
  }
  const symbol=new TextDecoder("utf-8",{fatal:true}).decode(bytes).replace(/\0+$/g,"").trim();
  if(!symbol || symbol.length>32) return undefined;
  return symbol;
}

/** Read ERC-20 decimals and symbol at the same pinned block; no token assumptions. */
export async function readErc20Metadata(args:{
  client:ReadOnlyRpcClient; chainId:ChainId; token:Address; source:string; now?:()=>number; blockNumber?:bigint;
}):Promise<TokenMetadataSnapshot>{
  if(!ADDRESS_RE.test(args.token)) throw new TypeError("Token must be a 20-byte address");
  if(!args.source.trim()) throw new TypeError("Data source label is required");
  const now=args.now??Date.now;
  const block=await args.client.getBlockByNumber(args.blockNumber??"latest");
  if(!block) throw new Error("Latest block is unavailable");
  const [decimalsData,symbolData]=await Promise.all([
    args.client.ethCall(args.token,"0x313ce567",block.number),
    args.client.ethCall(args.token,"0x95d89b41",block.number)
  ]);
  const decimals=decodeDecimals(decimalsData);
  const symbol=decodeSymbol(symbolData);
  const retrievedAt=now(), observedAt=Number(block.timestamp)*1000;
  if(!Number.isSafeInteger(observedAt)||observedAt<=0||retrievedAt<observedAt) throw new Error("Invalid block/retrieval timestamps");
  const provenance:DataProvenance={chainId:args.chainId,blockNumber:block.number,blockHash:block.hash,observedAt,retrievedAt,source:args.source,mode:"live"};
  return {chainId:args.chainId,token:args.token,decimals,...(symbol?{symbol}:{}),blockNumber:block.number,blockHash:block.hash,observedAt,retrievedAt,provenance};
}
