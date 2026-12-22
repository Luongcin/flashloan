import type { Address, ChainId, Hex } from "../../../packages/domain/src/index.js";
import { ReadOnlyRpcClient } from "./rpc-client.js";

const NODE_INTERFACE = "0x00000000000000000000000000000000000000C8" as const;
const SELECTOR_GAS_ESTIMATE_COMPONENTS = "0xc94e6eeb";

export interface ArbitrumGasComponentsQuote {
  chainId: ChainId;
  blockNumber: bigint;
  blockHash: Hex;
  gasEstimate: bigint;
  gasEstimateForL1: bigint;
  gasEstimateForL2: bigint;
  baseFee: bigint;
  l1BaseFeeEstimate: bigint;
  l1NativeFeeUpperBound: bigint;
  totalNativeFeeUpperBound: bigint;
  source: "arbitrum-node-interface-gasEstimateComponents";
  nodeInterface: typeof NODE_INTERFACE;
  executionEnabled: false;
}

function encodeGasEstimateComponents(to:Address,contractCreation:boolean,data:Hex):Hex {
  if(!/^0x[0-9a-fA-F]{40}$/.test(to)) throw new TypeError("Arbitrum gas estimate target must be an address");
  if(!/^0x(?:[0-9a-fA-F]{2})*$/.test(data)) throw new TypeError("Arbitrum calldata must be even-length hex bytes");
  const bytes=(data.length-2)/2;
  if(bytes>131_072) throw new RangeError("Arbitrum calldata exceeds supported bounds");
  const addressWord=to.slice(2).toLowerCase().padStart(64,"0");
  const boolWord=contractCreation?"0".repeat(63)+"1":"0".repeat(64);
  const offset=(96n).toString(16).padStart(64,"0");
  const length=BigInt(bytes).toString(16).padStart(64,"0");
  const payload=data.slice(2).toLowerCase().padEnd(Math.ceil(bytes/32)*64,"0");
  return (SELECTOR_GAS_ESTIMATE_COMPONENTS+addressWord+boolWord+offset+length+payload) as Hex;
}

/**
 * Read Arbitrum Nitro's virtual NodeInterface gasEstimateComponents method.
 * NodeInterface is RPC-intercepted at 0xc8 and is not a deployed contract.
 * The L1 gas component is padded and therefore treated as an upper estimate.
 */
export async function readArbitrumGasComponents(args:{
  chainId:ChainId;
  blockNumber:bigint;
  transactionTo:Address;
  transactionCalldata:Hex;
  contractCreation?:boolean;
  rpc:ReadOnlyRpcClient;
}):Promise<ArbitrumGasComponentsQuote>{
  if(args.chainId!==42161) throw new Error("ARBITRUM_GAS_UNSUPPORTED_CHAIN");
  if(args.blockNumber<0n) throw new RangeError("blockNumber must be non-negative");
  const actualChain=await args.rpc.getChainId();
  if(actualChain!==args.chainId) throw new Error("ARBITRUM_GAS_CHAIN_MISMATCH");
  const before=await args.rpc.getBlockByNumber(args.blockNumber);
  if(!before||before.number!==args.blockNumber) throw new Error("ARBITRUM_GAS_BLOCK_UNAVAILABLE");
  const data=encodeGasEstimateComponents(args.transactionTo,args.contractCreation??false,args.transactionCalldata);
  const result=await args.rpc.ethCall(NODE_INTERFACE,data,args.blockNumber);
  if(!/^0x[0-9a-fA-F]{256}$/.test(result)) throw new Error("ARBITRUM_GAS_MALFORMED_RESULT");
  const words=Array.from({length:4},(_,i)=>BigInt("0x"+result.slice(2+i*64,2+(i+1)*64)));
  const [gasEstimate,gasEstimateForL1,baseFee,l1BaseFeeEstimate]=words as [bigint,bigint,bigint,bigint];
  if(gasEstimateForL1>gasEstimate||baseFee<=0n||gasEstimate<=0n) throw new Error("ARBITRUM_GAS_INVALID_COMPONENTS");
  const after=await args.rpc.getBlockByNumber(args.blockNumber);
  if(!after||after.number!==before.number||after.hash.toLowerCase()!==before.hash.toLowerCase()) {
    throw new Error("ARBITRUM_GAS_BLOCK_HASH_CHANGED");
  }
  const l1NativeFeeUpperBound=gasEstimateForL1*baseFee;
  return {
    chainId:args.chainId,blockNumber:before.number,blockHash:before.hash,
    gasEstimate,gasEstimateForL1,gasEstimateForL2:gasEstimate-gasEstimateForL1,
    baseFee,l1BaseFeeEstimate,l1NativeFeeUpperBound,
    totalNativeFeeUpperBound:gasEstimate*baseFee,
    source:"arbitrum-node-interface-gasEstimateComponents",
    nodeInterface:NODE_INTERFACE,executionEnabled:false,
  };
}
