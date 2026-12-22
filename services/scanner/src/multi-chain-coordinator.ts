import { CHAIN_REGISTRY, resolveConfiguredRpc } from "../../../packages/chains/src/registry.js";
import type { ChainId, Hex } from "../../../packages/domain/src/index.js";
import { ReadOnlyRpcClient } from "./rpc-client.js";

export type ChainHealthStatus = "connected" | "rpc_not_configured" | "chain_mismatch" | "unavailable" | "invalid_block";

export interface ChainHealth {
  chainId: ChainId;
  name: string;
  status: ChainHealthStatus;
  blockNumber?: bigint;
  blockHash?: Hex;
  blockTimestamp?: bigint;
  checkedAt: number;
  errorCode?: string;
}

export interface MultiChainProbeClient {
  getChainId(): Promise<ChainId>;
  getBlockNumber(): Promise<bigint>;
  getBlockByNumber(block: bigint): Promise<{ number: bigint; hash: Hex; timestamp: bigint } | null>;
}

export interface MultiChainCoordinatorOptions {
  env: Readonly<Record<string, string | undefined>>;
  concurrency?: number;
  now?: () => number;
  createClient?: (url: string, chainId: ChainId) => MultiChainProbeClient;
}

function safeErrorCode(error: unknown): string {
  if (error instanceof Error && /timeout/i.test(error.message)) return "RPC_TIMEOUT";
  if (error instanceof Error && /HTTP status/i.test(error.message)) return "RPC_HTTP_ERROR";
  if (error instanceof Error && /network/i.test(error.message)) return "RPC_NETWORK_ERROR";
  return "RPC_UNAVAILABLE";
}

/**
 * Probes all configured EVM chains with bounded concurrency and per-chain
 * failure isolation. It never exposes endpoint URLs or submits transactions.
 */
export async function probeConfiguredChains(
  options: MultiChainCoordinatorOptions
): Promise<readonly ChainHealth[]> {
  const concurrency = options.concurrency ?? 3;
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 16) {
    throw new RangeError("concurrency must be an integer from 1 to 16");
  }
  const now = options.now ?? Date.now;
  const createClient = options.createClient ?? ((url: string) => new ReadOnlyRpcClient({ url }));
  const results: ChainHealth[] = new Array(CHAIN_REGISTRY.length);
  let cursor = 0;

  async function worker(): Promise<void> {
    while (true) {
      const index = cursor++;
      if (index >= CHAIN_REGISTRY.length) return;
      const definition = CHAIN_REGISTRY[index]!;
      const checkedAt = now();
      const url = resolveConfiguredRpc(definition.chainId, options.env);
      if (!url) {
        results[index] = { chainId: definition.chainId, name: definition.name, status: "rpc_not_configured", checkedAt, errorCode: "RPC_NOT_CONFIGURED" };
        continue;
      }
      try {
        const client = createClient(url, definition.chainId);
        const actualChainId = await client.getChainId();
        if (actualChainId !== definition.chainId) {
          results[index] = { chainId: definition.chainId, name: definition.name, status: "chain_mismatch", checkedAt, errorCode: "RPC_CHAIN_ID_MISMATCH" };
          continue;
        }
        const blockNumber = await client.getBlockNumber();
        if (blockNumber < 0n) {
          results[index] = { chainId: definition.chainId, name: definition.name, status: "invalid_block", checkedAt, errorCode: "RPC_BLOCK_NUMBER_INVALID" };
          continue;
        }
        const block = await client.getBlockByNumber(blockNumber);
        if (!block || block.number !== blockNumber || !/^0x[0-9a-fA-F]{64}$/.test(block.hash) || block.timestamp < 0n) {
          results[index] = { chainId: definition.chainId, name: definition.name, status: "invalid_block", checkedAt, errorCode: "RPC_BLOCK_HEADER_INVALID" };
          continue;
        }
        results[index] = { chainId: definition.chainId, name: definition.name, status: "connected", blockNumber, blockHash: block.hash, blockTimestamp: block.timestamp, checkedAt };
      } catch (error) {
        results[index] = { chainId: definition.chainId, name: definition.name, status: "unavailable", checkedAt, errorCode: safeErrorCode(error) };
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, CHAIN_REGISTRY.length) }, () => worker()));
  return results;
}
