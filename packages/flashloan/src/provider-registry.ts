import type { Address, ChainId } from "../../domain/src/index.js";

export const FLASHLOAN_PROTOCOLS = [
  "aave_v3",
  "balancer_v2",
  "balancer_v3",
  "morpho_blue",
  "spark_lend",
  "uniswap_v2_flash_swap",
  "maker_dss_flash",
  "erc3156_generic",
  "operator_defined"
] as const;

export type FlashloanProtocol = typeof FLASHLOAN_PROTOCOLS[number];

export type FlashloanFeeModel =
  | "governance_premium_onchain"
  | "protocol_fee_onchain"
  | "zero_fee_but_liquidity_limited"
  | "amm_repayment_formula"
  | "flash_mint_toll_and_ceiling"
  | "erc3156_lender_quote"
  | "operator_defined";

export interface FlashloanProviderConfig {
  id: string;
  chainId: ChainId;
  protocol: FlashloanProtocol;
  /** Operator-supplied deployed pool/provider address; never inferred. */
  providerAddress: Address;
  /** Explicit asset allowlist for this provider and chain. */
  supportedAssets: readonly Address[];
  /** Explicit fee model; no provider fee is assumed by default. */
  /** Expected fee in bps for config validation only; live value must be read/quoted. */
  feeBps: number;
  /** Describes how the protocol's actual fee is determined. */
  feeModel?: FlashloanFeeModel;
  feeSource: string;
  interfaceVersion: string;
  enabled: boolean;
}

export type ProviderResolution =
  | { ok: true; provider: FlashloanProviderConfig }
  | { ok: false; reasonCodes: readonly string[] };

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

/** Validate operator configuration before it can be used by a loan planner. */
export function validateFlashloanProvider(
  provider: FlashloanProviderConfig,
  requestedChainId: ChainId,
  requestedAsset: Address,
): ProviderResolution {
  const reasons: string[] = [];
  if (!provider.id.trim()) reasons.push("PROVIDER_ID_MISSING");
  if (!Number.isSafeInteger(provider.chainId) || provider.chainId <= 0 ||
      provider.chainId !== requestedChainId) reasons.push("PROVIDER_CHAIN_MISMATCH");
  if (!ADDRESS_RE.test(provider.providerAddress)) reasons.push("PROVIDER_ADDRESS_INVALID");
  if (!ADDRESS_RE.test(requestedAsset)) reasons.push("ASSET_ADDRESS_INVALID");
  if (!provider.supportedAssets.some((asset) =>
    ADDRESS_RE.test(asset) && asset.toLowerCase() === requestedAsset.toLowerCase()
  )) reasons.push("ASSET_NOT_SUPPORTED");
  if (!Number.isSafeInteger(provider.feeBps) || provider.feeBps < 0 || provider.feeBps > 10_000) {
    reasons.push("FEE_CONFIGURATION_INVALID");
  }
  if (!provider.feeSource.trim()) reasons.push("FEE_SOURCE_MISSING");
  if (!provider.interfaceVersion.trim()) reasons.push("INTERFACE_VERSION_MISSING");
  if (!provider.enabled) reasons.push("PROVIDER_DISABLED");
  return reasons.length
    ? { ok: false, reasonCodes: reasons }
    : { ok: true, provider };
}

/** Resolve exactly one explicitly configured provider; ambiguity fails closed. */
export function resolveFlashloanProvider(
  providers: readonly FlashloanProviderConfig[],
  chainId: ChainId,
  asset: Address,
  providerId: string,
): ProviderResolution {
  const matches = providers.filter((provider) =>
    provider.id === providerId && provider.chainId === chainId
  );
  if (matches.length === 0) return { ok: false, reasonCodes: ["PROVIDER_NOT_CONFIGURED"] };
  if (matches.length > 1) return { ok: false, reasonCodes: ["PROVIDER_CONFIGURATION_AMBIGUOUS"] };
  return validateFlashloanProvider(matches[0]!, chainId, asset);
}
