import type { Address, ChainId, Hex } from "../../../packages/domain/src/index.js";
import { ReadOnlyRpcClient } from "./rpc-client.js";

export interface TokenMetadata { chainId: ChainId; address: Address; decimals: number; symbol: string | null; blockNumber: bigint; }
const ADDRESS_RE=/^0x[0-9a-fA-F]{40}$/;
const WORD=/^[0-9a-fA-F]{64}$/;
function decodeWords(data: Hex): string[] {
 const body=data.slice(2);
 if(body.length===0 || body.length%64!==0) throw new Error("Malformed token ABI response");
 const result:string[]=[];
 for(let i=0;i<body.length;i+=64){const w=body.slice(i,i+64);if(!WORD.test(w))throw new Error("Malformed token ABI word");result.push(w);}
 return result;
}
function decodeDecimals(data:Hex):number {
 const w=decodeWords(data); if(w.length!==1)throw new Error("decimals() must return one ABI word");
 const value=BigInt(`0x${w[0]}`); if(value>255n)throw new Error("Token decimals exceeds uint8"); return Number(value);
}
function decodeSymbol(data:Hex):string|null {
 const body=data.slice(2); if(body.length===64 && /^[0-9a-fA-F]{64}$/.test(body)){
   const bytes=Uint8Array.from(body.match(/.{2}/g) ?? [],(pair)=>Number.parseInt(pair,16)); const end=bytes.indexOf(0); const value=new TextDecoder().decode(bytes.subarray(0,end<0?bytes.length:end)).trim();
   return value || null;
 }
 const w=decodeWords(data); if(w.length<2)throw new Error("Malformed symbol() ABI response");
 const offset=BigInt(`0x${w[0]}`); if(offset%32n!==0n || offset>BigInt(body.length/2-32))throw new Error("Invalid symbol ABI offset");
 const offsetBytes=Number(offset); const lengthWord=body.slice(offsetBytes*2,(offsetBytes+32)*2);
 if(lengthWord.length!==64)throw new Error("Invalid symbol ABI length");
 const length=BigInt(`0x${lengthWord}`); if(length>256n)throw new Error("Token symbol is too long");
 const size=Number(length); const start=(offsetBytes+32)*2; const encoded=body.slice(start,start+size*2);
 if(encoded.length!==size*2)throw new Error("Truncated token symbol");
 const bytes=Uint8Array.from(encoded.match(/.{2}/g) ?? [],(pair)=>Number.parseInt(pair,16)); const value=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
 if(!value || /[\u0000-\u001f\u007f]/.test(value))throw new Error("Invalid token symbol characters");
 return value;
}
export async function readTokenMetadata(args:{client:ReadOnlyRpcClient;chainId:ChainId;token:Address;blockNumber:bigint}):Promise<TokenMetadata>{
 if(!ADDRESS_RE.test(args.token))throw new TypeError("Token must be a 20-byte address");
 if(args.blockNumber<0n)throw new RangeError("blockNumber must be non-negative");
 const [decimalsData,symbolData]=await Promise.all([
  args.client.ethCall(args.token,"0x313ce567",args.blockNumber),
  args.client.ethCall(args.token,"0x95d89b41",args.blockNumber)
 ]);
 return {chainId:args.chainId,address:args.token,decimals:decodeDecimals(decimalsData),symbol:decodeSymbol(symbolData),blockNumber:args.blockNumber};
}
