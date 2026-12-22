import type { Address, ChainId } from "../../domain/src/index.js";
import { CHAIN_REGISTRY } from "../../chains/src/registry.js";
import type { FlashloanProviderConfig } from "../../flashloan/src/provider-registry.js";

export type StrategyId =
  | "cross_dex"
  | "triangular"
  | "multi_hop"
  | "liquidation"
  | "mev_aware"
  | "cross_chain_research";

export type CapabilityMode = "scan" | "simulate" | "testnet_execute" | "research_only";

export interface AssetConfig {
  chainId: ChainId;
  address: Address;
  symbol: string;
  decimals: number;
  enabled: boolean;
  /** Source used to verify token identity/metadata; never a user-facing assertion by itself. */
  metadataSource: string;
}

export interface DexDeployment {
  id: string;
  chainId: ChainId;
  protocol: "uniswap_v2" | "sushiswap_v2" | "pancakeswap_v2" | "operator_defined";
  router: Address;
  factory?: Address;
  feeBps: number;
  feeSource: string;
  enabled: boolean;
  /** Only adapters implemented and tested by this repository may be enabled. */
  adapter: "constant_product_v2";
}

export interface StrategyConfig {
  id: StrategyId;
  enabled: boolean;
  mode: CapabilityMode;
  supportedDexProtocols: readonly DexDeployment["protocol"][];
  requiresFlashloan: boolean;
  maxHops: number;
  description: string;
}

export interface PlatformConfig {
  enabledChainIds: readonly ChainId[];
  assets: readonly AssetConfig[];
  dexDeployments: readonly DexDeployment[];
  providers: readonly FlashloanProviderConfig[];
  strategies: readonly StrategyConfig[];
}

export interface CapabilityRequest {
  chainId: ChainId;
  asset: Address;
  strategy: StrategyId;
  providerId?: string;
  /** Selected provider IDs from the Control Center; omit to consider every eligible configured source. */
  providerIds?: readonly string[];
  dexDeploymentIds: readonly string[];
  requestedMode: CapabilityMode;
}

export type CapabilityResolution =
  | { ok: true; chainId: ChainId; asset: AssetConfig; strategy: StrategyConfig; providers: readonly FlashloanProviderConfig[]; dexDeployments: readonly DexDeployment[]; mode: CapabilityMode }
  | { ok: false; reasonCodes: readonly string[] };

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

/**
 * Resolves a requested chain/asset/strategy tuple against explicit operator
 * configuration. It does not discover addresses, infer fees, or enable anything.
 */
export function resolvePlatformCapability(
  config: PlatformConfig,
  request: CapabilityRequest
): CapabilityResolution {
  const reasons: string[] = [];
  const chain = CHAIN_REGISTRY.find((item) => item.chainId === request.chainId);
  if (!chain) reasons.push("CHAIN_UNSUPPORTED");
  else if (!config.enabledChainIds.includes(request.chainId)) reasons.push("CHAIN_DISABLED");

  if (!ADDRESS_RE.test(request.asset)) reasons.push("ASSET_ADDRESS_INVALID");
  const assets = config.assets.filter((item) =>
    item.chainId === request.chainId &&
    ADDRESS_RE.test(item.address) &&
    item.address.toLowerCase() === request.asset.toLowerCase()
  );
  if (assets.length === 0) reasons.push("ASSET_NOT_CONFIGURED");
  if (assets.length > 1) reasons.push("ASSET_CONFIGURATION_AMBIGUOUS");
  const asset = assets[0];
  if (asset && !asset.enabled) reasons.push("ASSET_DISABLED");
  if (asset && (!Number.isInteger(asset.decimals) || asset.decimals < 0 || asset.decimals > 36)) reasons.push("ASSET_DECIMALS_INVALID");
  if (asset && !asset.metadataSource.trim()) reasons.push("ASSET_METADATA_SOURCE_MISSING");

  const strategies = config.strategies.filter((item) => item.id === request.strategy);
  if (strategies.length === 0) reasons.push("STRATEGY_NOT_CONFIGURED");
  if (strategies.length > 1) reasons.push("STRATEGY_CONFIGURATION_AMBIGUOUS");
  const strategy = strategies[0];
  if (strategy && !strategy.enabled) reasons.push("STRATEGY_DISABLED");
  if (strategy && (!Number.isInteger(strategy.maxHops) || strategy.maxHops < 2 || strategy.maxHops > 6)) reasons.push("STRATEGY_HOP_LIMIT_INVALID");
  if (strategy?.id === "cross_chain_research" && request.requestedMode !== "research_only") reasons.push("CROSS_CHAIN_NOT_ATOMIC_RESEARCH_ONLY");
  if (strategy && request.requestedMode === "testnet_execute" && strategy.mode !== "testnet_execute") reasons.push("STRATEGY_EXECUTION_NOT_QUALIFIED");
  if (strategy && request.requestedMode === "simulate" && strategy.mode === "research_only") reasons.push("STRATEGY_RESEARCH_ONLY");

  const dexDeployments = request.dexDeploymentIds.map((id) => {
    const matches = config.dexDeployments.filter((item) => item.id === id && item.chainId === request.chainId);
    if (matches.length !== 1) {
      reasons.push(matches.length === 0 ? "DEX_NOT_CONFIGURED:" + id : "DEX_CONFIGURATION_AMBIGUOUS:" + id);
      return undefined;
    }
    const deployment = matches[0]!;
    if (!deployment.enabled) reasons.push("DEX_DISABLED:" + id);
    if (!ADDRESS_RE.test(deployment.router)) reasons.push("DEX_ROUTER_INVALID:" + id);
    if (!Number.isInteger(deployment.feeBps) || deployment.feeBps < 0 || deployment.feeBps > 10_000) reasons.push("DEX_FEE_INVALID:" + id);
    if (!deployment.feeSource.trim()) reasons.push("DEX_FEE_SOURCE_MISSING:" + id);
    if (deployment.adapter !== "constant_product_v2") reasons.push("DEX_ADAPTER_UNSUPPORTED:" + id);
    if (strategy && !strategy.supportedDexProtocols.includes(deployment.protocol)) reasons.push("DEX_STRATEGY_INCOMPATIBLE:" + id);
    return deployment;
  }).filter((item): item is DexDeployment => item !== undefined);
  if (strategy && strategy.id !== "liquidation" && dexDeployments.length === 0) reasons.push("DEX_DEPLOYMENT_REQUIRED");
  if (strategy?.id === "liquidation" && dexDeployments.length > 0) reasons.push("LIQUIDATION_DOES_NOT_USE_DEX_ROUTE_BY_DEFAULT");

  let providers: FlashloanProviderConfig[] = [];
  if (strategy?.requiresFlashloan) {
    if (request.providerId && request.providerIds?.length) reasons.push("FLASHLOAN_PROVIDER_SELECTION_CONFLICT");
    const selectedIds = request.providerId ? [request.providerId] : request.providerIds;
    const candidates = config.providers.filter((item) =>
      item.chainId === request.chainId &&
      (selectedIds === undefined || selectedIds.includes(item.id))
    );
    providers = candidates.filter((provider) =>
      provider.enabled &&
      ADDRESS_RE.test(provider.providerAddress) &&
      Boolean(asset && provider.supportedAssets.some((token) =>
        ADDRESS_RE.test(token) && token.toLowerCase() === asset.address.toLowerCase()
      )) &&
      Boolean(provider.feeSource.trim()) &&
      Number.isInteger(provider.feeBps) && provider.feeBps >= 0 && provider.feeBps <= 10_000
    );
    if (candidates.length === 0 || providers.length === 0) reasons.push("FLASHLOAN_PROVIDER_NOT_CONFIGURED_OR_ELIGIBLE");
    if (selectedIds && providers.length !== selectedIds.length) reasons.push("FLASHLOAN_PROVIDER_SELECTION_PARTIALLY_INELIGIBLE");
  } else if (request.providerId || request.providerIds?.length) {
    reasons.push("UNEXPECTED_FLASHLOAN_PROVIDER");
  }

  if (request.requestedMode === "testnet_execute" && (!strategy || strategy.mode !== "testnet_execute")) reasons.push("EXECUTION_MODE_NOT_QUALIFIED");
  if (request.requestedMode !== "research_only" && strategy?.mode === "research_only") reasons.push("RESEARCH_ONLY_STRATEGY");

  return reasons.length || !asset || !strategy
    ? { ok: false, reasonCodes: [...new Set(reasons)] }
    : { ok: true, chainId: request.chainId, asset, strategy, providers, dexDeployments, mode: request.requestedMode };
}

/** Configuration-level validation, suitable for startup/readiness checks. */
export function validatePlatformConfig(config: PlatformConfig): readonly string[] {
  const reasons: string[] = [];
  const knownChains = new Set(CHAIN_REGISTRY.map((item) => item.chainId));
  for (const id of config.enabledChainIds) if (!knownChains.has(id)) reasons.push("UNKNOWN_ENABLED_CHAIN:" + id);
  if (new Set(config.enabledChainIds).size !== config.enabledChainIds.length) reasons.push("DUPLICATE_ENABLED_CHAIN");
  const assetKeys = new Set<string>();
  for (const asset of config.assets) {
    const key = asset.chainId + ":" + asset.address.toLowerCase();
    if (assetKeys.has(key)) reasons.push("DUPLICATE_ASSET:" + key);
    assetKeys.add(key);
    if (!knownChains.has(asset.chainId)) reasons.push("ASSET_CHAIN_UNSUPPORTED:" + key);
    if (!ADDRESS_RE.test(asset.address)) reasons.push("ASSET_ADDRESS_INVALID:" + key);
  }
  const dexIds = new Set<string>();
  for (const dex of config.dexDeployments) {
    if (dexIds.has(dex.id)) reasons.push("DUPLICATE_DEX_ID:" + dex.id);
    dexIds.add(dex.id);
    if (!knownChains.has(dex.chainId)) reasons.push("DEX_CHAIN_UNSUPPORTED:" + dex.id);
  }
  const strategyIds = new Set<string>();
  for (const strategy of config.strategies) {
    if (strategyIds.has(strategy.id)) reasons.push("DUPLICATE_STRATEGY:" + strategy.id);
    strategyIds.add(strategy.id);
  }
  return [...new Set(reasons)];
}
