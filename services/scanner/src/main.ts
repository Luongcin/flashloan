import { CHAIN_REGISTRY, resolveConfiguredRpc } from "../../../packages/chains/src/registry.js";

export interface ScannerConfiguration {
  configuredChains: number[];
  missingRpcChains: number[];
  executionEnabled: false;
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
