import type { Address, ChainId, Hex } from "../../../packages/domain/src/index.js";
import type { ReadOnlyRpcClient } from "./rpc-client.js";
import { PoolRegistry, type RegisteredPool } from "./pool-registry.js";

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const HASH_RE = /^0x[0-9a-fA-F]{64}$/;
const PAIR_CREATED_TOPIC = "0x0d3648bd0f6ba80134a33ba9275ac585d9d315f0ad8355cddefde31afa28d0e9" as Hex;
const GET_PAIR_SELECTOR = "0xe6a43905";

export interface FactoryDiscoveryConfig {
  chainId: ChainId;
  factory: Address;
  source: string;
  fromBlock: bigint;
  toBlock?: bigint;
  chunkSize?: number;
  maxBlocks?: number;
  maxPairs?: number;
  allowlist?: readonly Address[];
  denylist?: readonly Address[];
}
export interface DiscoveredPair {
  chainId: ChainId;
  factory: Address;
  address: Address;
  token0: Address;
  token1: Address;
  createdBlock: bigint;
  transactionHash: Hex;
  source: string;
  verified: true;
}
export interface FactoryDiscoveryResult {
  chainId: ChainId;
  factory: Address;
  fromBlock: bigint;
  toBlock: bigint;
  scannedBlocks: bigint;
  discovered: readonly DiscoveredPair[];
  registered: readonly Address[];
  skipped: readonly { address: Address; reason: string }[];
  executionEnabled: false;
}
function wordAddress(value: Address): string { return value.slice(2).toLowerCase().padStart(64, "0"); }
function decodeAddressWord(value: string): Address {
  if (!/^[0-9a-fA-F]{64}$/.test(value) || !/^0{24}/.test(value)) throw new Error("Malformed indexed address");
  return ("0x" + value.slice(24)) as Address;
}
function blockTag(value: bigint): string {
  if (value < 0n) throw new RangeError("Block number must be non-negative");
  return "0x" + value.toString(16);
}
function normalizeSet(values: readonly Address[] | undefined): Set<string> {
  for (const value of values ?? []) if (!ADDRESS_RE.test(value)) throw new TypeError("Allow/deny list contains invalid address");
  return new Set((values ?? []).map(value => value.toLowerCase()));
}

/**
 * Discover Uniswap-V2-compatible PairCreated events in bounded log windows.
 * Every pair is checked against factory.getPair and bytecode at the pinned
 * range-end block before it can enter the operator's pool registry.
 */
export async function discoverV2FactoryPairs(args: {
  config: FactoryDiscoveryConfig;
  rpc: ReadOnlyRpcClient;
  registry: PoolRegistry;
}): Promise<FactoryDiscoveryResult> {
  const { config, rpc, registry } = args;
  if (!ADDRESS_RE.test(config.factory)) throw new TypeError("Factory must be a 20-byte address");
  if (!config.source.trim()) throw new TypeError("Factory source is required");
  if (config.fromBlock < 0n) throw new RangeError("fromBlock must be non-negative");
  const chunkSize = config.chunkSize ?? 2_000;
  const maxBlocks = config.maxBlocks ?? 100_000;
  const maxPairs = config.maxPairs ?? 2_000;
  if (!Number.isSafeInteger(chunkSize) || chunkSize < 1 || chunkSize > 10_000) throw new RangeError("chunkSize must be 1..10000");
  if (!Number.isSafeInteger(maxBlocks) || maxBlocks < 1 || maxBlocks > 1_000_000) throw new RangeError("maxBlocks must be 1..1000000");
  if (!Number.isSafeInteger(maxPairs) || maxPairs < 1 || maxPairs > 20_000) throw new RangeError("maxPairs must be 1..20000");
  if (await rpc.getChainId() !== config.chainId) throw new Error("RPC chain mismatch for factory discovery");
  const latest = await rpc.getBlockNumber();
  const toBlock = config.toBlock ?? latest;
  if (toBlock > latest || toBlock < config.fromBlock) throw new RangeError("Invalid discovery block range");
  const scannedBlocks = toBlock - config.fromBlock + 1n;
  if (scannedBlocks > BigInt(maxBlocks)) throw new RangeError("Discovery range exceeds maxBlocks; split the scan into smaller jobs");

  const before = await rpc.getBlockByNumber(toBlock);
  if (!before) throw new Error("Factory discovery range-end block is unavailable");
  const factoryCode = await rpc.getCode(config.factory, toBlock);
  if (factoryCode === "0x") throw new Error("Factory has no bytecode at the selected block");

  const allow = normalizeSet(config.allowlist);
  const deny = normalizeSet(config.denylist);
  const logs: Array<{ topics: string[]; data: string; blockNumber: string; transactionHash: string }> = [];
  for (let start = config.fromBlock; start <= toBlock; start += BigInt(chunkSize)) {
    const end = start + BigInt(chunkSize) - 1n > toBlock ? toBlock : start + BigInt(chunkSize) - 1n;
    const batch = await rpc.call<Array<{ topics: string[]; data: string; blockNumber: string; transactionHash: string }>>(
      "eth_getLogs",
      [{ address: config.factory, fromBlock: blockTag(start), toBlock: blockTag(end), topics: [PAIR_CREATED_TOPIC] }]
    );
    if (!Array.isArray(batch)) throw new Error("Malformed eth_getLogs result");
    logs.push(...batch);
    if (logs.length > maxPairs * 4) throw new RangeError("Factory emitted too many events; narrow the scan range");
  }
  const validLogs = logs.filter(log => Array.isArray(log.topics) && log.topics.length === 3 && log.topics[0]?.toLowerCase() === PAIR_CREATED_TOPIC.toLowerCase() && /^0x(?:[0-9a-fA-F]{2})+$/.test(log.data) && log.data.length >= 130 && /^0x[0-9a-fA-F]+$/.test(log.blockNumber) && HASH_RE.test(log.transactionHash));
  validLogs.sort((a, b) => BigInt(a.blockNumber) < BigInt(b.blockNumber) ? -1 : BigInt(a.blockNumber) > BigInt(b.blockNumber) ? 1 : a.transactionHash.localeCompare(b.transactionHash));

  const discovered: DiscoveredPair[] = [];
  const skipped: Array<{ address: Address; reason: string }> = [];
  const seen = new Set<string>();
  for (const log of validLogs) {
    if (!Array.isArray(log.topics) || log.topics.length !== 3 || log.topics[0]?.toLowerCase() !== PAIR_CREATED_TOPIC.toLowerCase()) continue;
    if (!/^0x(?:[0-9a-fA-F]{2})+$/.test(log.data) || log.data.length < 130 || !/^0x[0-9a-fA-F]+$/.test(log.blockNumber) || !HASH_RE.test(log.transactionHash)) continue;
    let token0: Address, token1: Address, pair: Address;
    try {
      token0 = decodeAddressWord(log.topics[1]!.slice(2));
      token1 = decodeAddressWord(log.topics[2]!.slice(2));
      pair = decodeAddressWord(log.data.slice(2, 66));
    } catch { continue; }
    const key = pair.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (token0.toLowerCase() >= token1.toLowerCase() || token0.toLowerCase() === token1.toLowerCase()) {
      skipped.push({ address: pair, reason: "INVALID_TOKEN_ORDER" }); continue;
    }
    if (deny.has(key)) { skipped.push({ address: pair, reason: "DENYLISTED" }); continue; }
    if (allow.size > 0 && !allow.has(key)) { skipped.push({ address: pair, reason: "NOT_ALLOWLISTED" }); continue; }
    if (BigInt(log.blockNumber) < config.fromBlock || BigInt(log.blockNumber) > toBlock) {
      skipped.push({ address: pair, reason: "EVENT_OUTSIDE_RANGE" }); continue;
    }
    const [pairCode, factoryPair] = await Promise.all([
      rpc.getCode(pair, toBlock),
      rpc.ethCall(config.factory, (GET_PAIR_SELECTOR + wordAddress(token0) + wordAddress(token1)) as Hex, toBlock)
    ]);
    if (pairCode === "0x") { skipped.push({ address: pair, reason: "PAIR_HAS_NO_CODE" }); continue; }
    if (factoryPair.toLowerCase() !== ("0x" + wordAddress(pair)).toLowerCase()) {
      skipped.push({ address: pair, reason: "FACTORY_GETPAIR_MISMATCH" }); continue;
    }
    discovered.push({
      chainId: config.chainId, factory: config.factory, address: pair, token0, token1,
      createdBlock: BigInt(log.blockNumber), transactionHash: log.transactionHash as Hex,
      source: config.source, verified: true
    });
    if (discovered.length >= maxPairs) break;
  }

  const after = await rpc.getBlockByNumber(toBlock);
  if (!after || after.hash.toLowerCase() !== before.hash.toLowerCase()) throw new Error("FACTORY_DISCOVERY_REORG_DETECTED");
  const registered: Address[] = [];
  for (const item of discovered) {
    try {
      const pool: RegisteredPool = { chainId: item.chainId, address: item.address, protocol: "uniswap-v2-compatible", source: item.source };
      registry.register(pool);
      registered.push(item.address);
    } catch (error) {
      skipped.push({ address: item.address, reason: error instanceof Error && /already registered/i.test(error.message) ? "ALREADY_REGISTERED" : "REGISTRY_REJECTED" });
    }
  }
  return { chainId: config.chainId, factory: config.factory, fromBlock: config.fromBlock, toBlock, scannedBlocks, discovered, registered, skipped, executionEnabled: false };
}
