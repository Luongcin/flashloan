import type { Address, ChainId, DataProvenance, Hex } from "../../../packages/domain/src/index.js";
import { ReadOnlyRpcClient } from "./rpc-client.js";

export interface V2PoolSnapshot {
  protocol: "uniswap-v2-compatible"; chainId: ChainId; pool: Address;
  token0: Address; token1: Address; reserve0: bigint; reserve1: bigint;
  blockNumber: bigint; blockHash: Hex; observedAt: number; retrievedAt: number;
  provenance: DataProvenance;
}
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const WORD_RE = /^[0-9a-fA-F]{64}$/;
function words(data: Hex): string[] {
  const body = data.slice(2);
  if (body.length === 0 || body.length % 64 !== 0) throw new Error("Malformed ABI return data");
  const out: string[] = [];
  for (let i = 0; i < body.length; i += 64) out.push(body.slice(i, i + 64));
  if (out.some((word) => !WORD_RE.test(word))) throw new Error("Malformed ABI word");
  return out;
}
function decodeAddress(data: Hex): Address {
  const value = words(data);
  if (value.length !== 1 || !/^0{24}[0-9a-fA-F]{40}$/.test(value[0]!)) throw new Error("Invalid ABI address result");
  return `0x${value[0]!.slice(24)}` as Address;
}
function decodeReserves(data: Hex): [bigint, bigint] {
  const value = words(data);
  if (value.length !== 3) throw new Error("getReserves must return three ABI words");
  const reserve0 = BigInt(`0x${value[0]}`), reserve1 = BigInt(`0x${value[1]}`);
  if (reserve0 >= 1n << 112n || reserve1 >= 1n << 112n) throw new Error("V2 reserve exceeds uint112");
  return [reserve0, reserve1];
}

/** Read a V2-compatible pool at one pinned block. No DEX deployment is assumed. */
export async function readV2PoolSnapshot(args: {
  client: ReadOnlyRpcClient; chainId: ChainId; pool: Address; source: string;
  now?: () => number;
  blockNumber?: bigint;
}): Promise<V2PoolSnapshot> {
  if (!ADDRESS_RE.test(args.pool)) throw new TypeError("Pool must be a 20-byte address");
  if (!args.source.trim()) throw new TypeError("Data source label is required");
  const now = args.now ?? Date.now;
  const block = await args.client.getBlockByNumber(args.blockNumber ?? "latest");
  if (!block) throw new Error("Latest block is unavailable");
  const blockTag = block.number;
  const [token0Data, token1Data, reservesData] = await Promise.all([
    args.client.ethCall(args.pool, "0x0dfe1681", blockTag),
    args.client.ethCall(args.pool, "0xd21220a7", blockTag),
    args.client.ethCall(args.pool, "0x0902f1ac", blockTag),
  ]);
  const token0 = decodeAddress(token0Data), token1 = decodeAddress(token1Data);
  if (token0.toLowerCase() === token1.toLowerCase()) throw new Error("Pool token addresses must differ");
  const [reserve0, reserve1] = decodeReserves(reservesData);
  const retrievedAt = now();
  const observedAt = Number(block.timestamp) * 1000;
  if (!Number.isSafeInteger(observedAt) || observedAt <= 0 || retrievedAt < observedAt) throw new Error("Invalid block/retrieval timestamps");
  const provenance: DataProvenance = { chainId: args.chainId, blockNumber: block.number, blockHash: block.hash, observedAt, retrievedAt, source: args.source, mode: "live" };
  return { protocol: "uniswap-v2-compatible", chainId: args.chainId, pool: args.pool, token0, token1, reserve0, reserve1, blockNumber: block.number, blockHash: block.hash, observedAt, retrievedAt, provenance };
}
