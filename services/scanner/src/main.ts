import { CHAIN_REGISTRY, resolveConfiguredRpc } from "../../../packages/chains/src/registry.js";
import { ReadOnlyRpcClient } from "./rpc-client.js";
import { filterProvidersBySelection, loadProviderSelectionFromControlPlane, type ProviderSelection } from "./provider-selection.js";\nimport type { FlashloanProtocol } from "../../../packages/flashloan/src/provider-registry.js";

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
): Promise<ProviderSelection> {
  const baseUrl = env.FLASHLOAN_CONTROL_PLANE_URL;
  const token = env.SCANNER_CONTROL_TOKEN;
  if (!baseUrl || !token) throw new Error("FLASHLOAN_CONTROL_PLANE_URL and SCANNER_CONTROL_TOKEN are required");
  return loadProviderSelectionFromControlPlane({ baseUrl, token });
}

/** Read the saved website allow-list and apply it before provider capability resolution. */
export async function getSelectedProviderCandidates<T extends { protocol: FlashloanProtocol }>(
  providers: readonly T[],
  env: Readonly<Record<string, string | undefined>>,
): Promise<T[]> {
  const selection = await readProviderSelectionFromControlPlane(env);
  return filterProvidersBySelection(providers, selection);
}
