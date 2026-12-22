import type { Address, Hex } from "../../../packages/domain/src/index.js";
import { CHAIN_REGISTRY, resolveConfiguredRpc } from "../../../packages/chains/src/registry.js";
import type { FlashloanProtocol } from "../../../packages/flashloan/src/provider-registry.js";
import { listProviderDeployments } from "./provider-deployments.js";
import { listProviderAdapterBindings, type ProviderAdapterBinding } from "./provider-adapter-registry.js";
import { readLiveProviderQuote, type LiveProviderQuote } from "./provider-quotes.js";
import { filterProvidersBySelection, loadProviderSelectionFromControlPlane, type ProviderSelection } from "./provider-selection.js";
import { ReadOnlyRpcClient } from "./rpc-client.js";
import { verifyAdapterDeployment, type AdapterDeploymentVerificationRequest, type AdapterDeploymentVerificationResult } from "./adapter-deployment-verifier.js";
import { PoolRegistry } from "./pool-registry.js";
import { collectLiveMarketSnapshot, type LiveMarketSnapshot } from "./market-snapshot.js";
import { discoverV2FactoryPairs, type FactoryDiscoveryConfig, type FactoryDiscoveryResult } from "./factory-discovery.js";

export interface ScannerConfiguration {
  configuredChains: number[];
  missingRpcChains: number[];
  executionEnabled: false;
}

export interface ChainProbeResult {
  chainId: number;
  blockNumber: bigint;
  rpcUrlConfigured: true;
}

/** Read-only configuration inspection; never submits transactions. */
export function inspectScannerConfiguration(
  env: Readonly<Record<string, string | undefined>>,
): ScannerConfiguration {
  const configuredChains: number[] = [];
  const missingRpcChains: number[] = [];
  for (const chain of CHAIN_REGISTRY) {
    if (resolveConfiguredRpc(chain.chainId, env)) configuredChains.push(chain.chainId);
    else missingRpcChains.push(chain.chainId);
  }
  return { configuredChains, missingRpcChains, executionEnabled: false };
}

/** Verify that a configured endpoint really serves the expected chain. */
export async function probeChain(
  chainId: number,
  env: Readonly<Record<string, string | undefined>>,
): Promise<ChainProbeResult> {
  const definition = CHAIN_REGISTRY.find((chain) => chain.chainId === chainId);
  if (!definition) throw new Error(`Unsupported chain ID: ${chainId}`);
  const url = resolveConfiguredRpc(chainId, env);
  if (!url) throw new Error(`RPC is not configured for ${definition.name}`);

  const client = new ReadOnlyRpcClient({ url });
  const actualChainId = await client.getChainId();
  if (actualChainId !== chainId) {
    throw new Error(`RPC chain mismatch: expected ${chainId}, received ${actualChainId}`);
  }
  return {
    chainId,
    blockNumber: await client.getBlockNumber(),
    rpcUrlConfigured: true,
  };
}

/** Load the website's saved allow-list through the token-protected local control-plane endpoint. */
export async function readProviderSelectionFromControlPlane(
  env: Readonly<Record<string, string | undefined>>,
  fetchImpl?: typeof fetch,
): Promise<ProviderSelection> {
  const baseUrl = env.FLASHLOAN_CONTROL_PLANE_URL;
  const token = env.SCANNER_CONTROL_TOKEN;
  if (!baseUrl || !token) throw new Error("FLASHLOAN_CONTROL_PLANE_URL and SCANNER_CONTROL_TOKEN are required");
  return loadProviderSelectionFromControlPlane({ baseUrl, token, ...(fetchImpl ? { fetchImpl } : {}) });
}

/** Apply the saved website allow-list before provider capability resolution. */
export async function getSelectedProviderCandidates<T extends { protocol: FlashloanProtocol }>(
  providers: readonly T[],
  env: Readonly<Record<string, string | undefined>>,
): Promise<T[]> {
  const selection = await readProviderSelectionFromControlPlane(env);
  return filterProvidersBySelection(providers, selection);
}

export type ProviderScanItem =
  | { deploymentId: string; protocol: FlashloanProtocol; status: "quoted"; quote: LiveProviderQuote }
  | { deploymentId: string; protocol: FlashloanProtocol; status: "not_applicable"; reason: string }
  | { deploymentId: string; protocol: FlashloanProtocol; status: "read_failed"; reason: string };

/** Verify an operator-supplied adapter deployment against one pinned RPC block. */
export async function verifyConfiguredAdapterDeployment(
  request: AdapterDeploymentVerificationRequest,
  env: Readonly<Record<string, string | undefined>>,
  fetchImpl?: typeof fetch,
): Promise<AdapterDeploymentVerificationResult> {
  const chain = CHAIN_REGISTRY.find((item) => item.chainId === request.chainId);
  if (!chain) throw new Error(`Unsupported chain ID: ${request.chainId}`);
  const url = resolveConfiguredRpc(request.chainId, env);
  if (!url) throw new Error(`RPC is not configured for ${chain.name}`);
  const rpc = new ReadOnlyRpcClient({ url, ...(fetchImpl ? { fetchImpl } : {}) });
  return verifyAdapterDeployment(request, rpc);
}

/** Return chain-specific provider-to-adapter capability bindings for the Control Center. */
export function getProviderAdapterCandidates(chainId: number): readonly ProviderAdapterBinding[] {
  const chain = CHAIN_REGISTRY.find((item) => item.chainId === chainId);
  if (!chain) throw new Error(`Unsupported chain ID: ${chainId}`);
  return listProviderAdapterBindings(chainId);
}

export interface ProviderScanResult {
  chainId: number;
  selectedIds: readonly string[];
  quotes: readonly ProviderScanItem[];
  selectedProtocolsWithoutDeployment: readonly FlashloanProtocol[];
  executionEnabled: false;
}

/**
 * Executes a read-only, pinned-block quote sweep over the provider deployments
 * selected in the website. It deliberately does not submit transactions or
 * promote a quote into execution eligibility.
 */
export async function scanSelectedProviderQuotes(args: {
  chainId: number;
  asset: Address;
  amount: bigint;
  blockNumber?: bigint;
  blockHash?: Hex;
  env: Readonly<Record<string, string | undefined>>;
  fetchImpl?: typeof fetch;
}): Promise<ProviderScanResult> {
  if (args.amount <= 0n || !/^0x[0-9a-fA-F]{40}$/.test(args.asset)) throw new TypeError("Invalid scan asset or amount");
  const chain = CHAIN_REGISTRY.find((item) => item.chainId === args.chainId);
  if (!chain) throw new Error(`Unsupported chain ID: ${args.chainId}`);
  const rpcUrl = resolveConfiguredRpc(args.chainId, args.env);
  if (!rpcUrl) throw new Error(`RPC is not configured for ${chain.name}`);

  const selection = await readProviderSelectionFromControlPlane(args.env, args.fetchImpl);
  const allOnChain = listProviderDeployments(args.chainId);
  const selected = filterProvidersBySelection(allOnChain, selection);
  const rpc = new ReadOnlyRpcClient({ url: rpcUrl, ...(args.fetchImpl ? { fetchImpl: args.fetchImpl } : {}) });
  const actualChain = await rpc.getChainId();
  if (actualChain !== args.chainId) throw new Error(`RPC chain mismatch: expected ${args.chainId}, received ${actualChain}`);

  const selectedProtocolsWithoutDeployment = selection.protocols.filter((protocol) =>
    !allOnChain.some((deployment) => deployment.protocol === protocol)
  );
  const quotes = await Promise.all(selected.map(async (deployment): Promise<ProviderScanItem> => {
    if (deployment.protocol === "uniswap_v2_flash_swap") {
      return {
        deploymentId: deployment.id,
        protocol: deployment.protocol,
        status: "not_applicable",
        reason: "Uniswap V2 requires a token pair; resolve the pair from its factory before calculating same-token repayment.",
      };
    }
    try {
      const quote = await readLiveProviderQuote(deployment, args.asset, args.amount, rpc, args.blockNumber);
      if (args.blockNumber !== undefined && quote.blockNumber !== args.blockNumber) throw new Error("Provider quote block does not match requested market block");
      if (args.blockHash !== undefined && quote.blockHash.toLowerCase() !== args.blockHash.toLowerCase()) throw new Error("Provider quote hash does not match requested market block");
      return { deploymentId: deployment.id, protocol: deployment.protocol, status: "quoted", quote };
    } catch (error) {
      return {
        deploymentId: deployment.id,
        protocol: deployment.protocol,
        status: "read_failed",
        reason: error instanceof Error ? error.message : "Unknown provider read failure",
      };
    }
  }));
  return {
    chainId: args.chainId,
    selectedIds: selection.selectedIds,
    quotes,
    selectedProtocolsWithoutDeployment,
    executionEnabled: false,
  };
}


/** Run a pinned read-only market scan over the operator's explicit pool registry. */
export async function scanRegisteredMarket(args: {
  chainId: number;
  registry: PoolRegistry;
  env: Readonly<Record<string, string | undefined>>;
  concurrency?: number;
  maxHops?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
}): Promise<LiveMarketSnapshot> {
  const definition = CHAIN_REGISTRY.find((chain) => chain.chainId === args.chainId);
  if (!definition) throw new Error(`Unsupported chain ID: ${args.chainId}`);
  const url = resolveConfiguredRpc(args.chainId, args.env);
  if (!url) throw new Error(`RPC is not configured for ${definition.name}`);
  const rpc = new ReadOnlyRpcClient({
    url,
    ...(args.fetchImpl ? { fetchImpl: args.fetchImpl } : {}),
  });
  return collectLiveMarketSnapshot({
    chainId: args.chainId,
    registry: args.registry,
    rpc,
    ...(args.concurrency === undefined ? {} : { concurrency: args.concurrency }),
    ...(args.maxHops === undefined ? {} : { maxHops: args.maxHops }),
    ...(args.now === undefined ? {} : { now: args.now }),
  });
}


export interface FactoryMarketScanResult {
  discovery: FactoryDiscoveryResult;
  market: LiveMarketSnapshot;
  executionEnabled: false;
}

/**
 * End-to-end read-only flow: discover and verify factory pairs, register them
 * in memory, then read all resulting V2 pools and discover market cycles at a
 * single pinned market block. Nothing is persisted or executed.
 */
export async function scanFactoryAndMarket(args: {
  config: FactoryDiscoveryConfig;
  env: Readonly<Record<string, string | undefined>>;
  concurrency?: number;
  maxHops?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
}): Promise<FactoryMarketScanResult> {
  const definition = CHAIN_REGISTRY.find((chain) => chain.chainId === args.config.chainId);
  if (!definition) throw new Error(`Unsupported chain ID: ${args.config.chainId}`);
  const url = resolveConfiguredRpc(args.config.chainId, args.env);
  if (!url) throw new Error(`RPC is not configured for ${definition.name}`);
  const rpc = new ReadOnlyRpcClient({
    url,
    ...(args.fetchImpl ? { fetchImpl: args.fetchImpl } : {}),
  });
  const registry = new PoolRegistry();
  const discovery = await discoverV2FactoryPairs({ config: args.config, rpc, registry });
  const market = await collectLiveMarketSnapshot({
    chainId: args.config.chainId,
    registry,
    rpc,
    ...(args.concurrency === undefined ? {} : { concurrency: args.concurrency }),
    ...(args.maxHops === undefined ? {} : { maxHops: args.maxHops }),
    ...(args.now === undefined ? {} : { now: args.now }),
  });
  return { discovery, market, executionEnabled: false };
}
