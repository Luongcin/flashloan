import type { ChainId } from "../../domain/src/index.js";

export interface ChainDefinition {
  chainId: ChainId;
  name: string;
  rpcEnvVar: string;
  explorerBaseUrl: string;
  enabledByDefault: boolean;
}

/** Supported EVM network metadata. RPC URLs are supplied only via environment. */
export const CHAIN_REGISTRY: readonly ChainDefinition[] = [
  { chainId: 1, name: "Ethereum", rpcEnvVar: "ETHEREUM_RPC_URL", explorerBaseUrl: "https://etherscan.io", enabledByDefault: false },
  { chainId: 42161, name: "Arbitrum One", rpcEnvVar: "ARBITRUM_RPC_URL", explorerBaseUrl: "https://arbiscan.io", enabledByDefault: false },
  { chainId: 8453, name: "Base", rpcEnvVar: "BASE_RPC_URL", explorerBaseUrl: "https://basescan.org", enabledByDefault: false },
  { chainId: 56, name: "BNB Chain", rpcEnvVar: "BNB_CHAIN_RPC_URL", explorerBaseUrl: "https://bscscan.com", enabledByDefault: false },
  { chainId: 137, name: "Polygon PoS", rpcEnvVar: "POLYGON_RPC_URL", explorerBaseUrl: "https://polygonscan.com", enabledByDefault: false },
  { chainId: 10, name: "Optimism", rpcEnvVar: "OPTIMISM_RPC_URL", explorerBaseUrl: "https://optimistic.etherscan.io", enabledByDefault: false },
  { chainId: 43114, name: "Avalanche C-Chain", rpcEnvVar: "AVALANCHE_RPC_URL", explorerBaseUrl: "https://snowtrace.io", enabledByDefault: false }
] as const;

export function getChainDefinition(chainId: ChainId): ChainDefinition | undefined {
  return CHAIN_REGISTRY.find((chain) => chain.chainId === chainId);
}

export function resolveConfiguredRpc(
  chainId: ChainId,
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const chain = getChainDefinition(chainId);
  if (!chain) return undefined;
  const url = env[chain.rpcEnvVar]?.trim();
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}
