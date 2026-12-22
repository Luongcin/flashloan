import type { DataProvenance } from "../../../packages/domain/src/index.js";
import type { ArbitrageQuote } from "./profit-engine.js";
import { assessArbitrageRisk, type RiskAssessment, type RiskPolicy } from "./risk-engine.js";
import type { LiveProviderQuote } from "./provider-quotes.js";

export interface ProviderRiskAssessment extends RiskAssessment {
  providerDeploymentId: string;
  providerProtocol: string;
}

/**
 * Final fail-closed risk gate for a priced provider candidate.
 * The provider's provenance is mandatory and must identify the exact same
 * block as both the quote and all market inputs.
 */
export function assessProviderArbitrageRisk(args: {
  quote: ArbitrageQuote;
  providerQuote: LiveProviderQuote;
  provenance: readonly DataProvenance[];
  providerProvenance: DataProvenance;
  policy: RiskPolicy;
  now?: number;
}): ProviderRiskAssessment {
  const now = args.now ?? Date.now();
  const reasons: string[] = [];
  const provider = args.providerQuote;
  const proof = args.providerProvenance;

  if (provider.executionEligible !== false) reasons.push("PROVIDER_EXECUTION_NOT_LOCKED");
  if (provider.chainId !== args.quote.chainId) reasons.push("PROVIDER_CHAIN_MISMATCH");
  if (provider.asset.toLowerCase() !== args.quote.startToken.toLowerCase()) reasons.push("PROVIDER_ASSET_MISMATCH");
  if (provider.amount !== args.quote.amountIn) reasons.push("PROVIDER_AMOUNT_MISMATCH");
  if (provider.liquidity < args.quote.amountIn) reasons.push("PROVIDER_CAPACITY_INSUFFICIENT");
  if (provider.feeAmount === null || provider.feeAmount !== args.quote.flashloanPremium) reasons.push("PROVIDER_FEE_MISMATCH");
  if (provider.blockNumber !== args.quote.blockNumber ||
      provider.blockHash.toLowerCase() !== args.quote.blockHash.toLowerCase()) {
    reasons.push("PROVIDER_BLOCK_MISMATCH");
  }
  if (provider.reserveActive === false) reasons.push("PROVIDER_RESERVE_INACTIVE");
  if (provider.reservePaused === true) reasons.push("PROVIDER_RESERVE_PAUSED");
  if (provider.flashLoanEnabled === false) reasons.push("PROVIDER_FLASHLOAN_DISABLED");
  if (provider.providerLive === false) reasons.push("PROVIDER_NOT_LIVE");

  if (proof.mode !== "live" || proof.chainId !== provider.chainId ||
      proof.blockNumber !== provider.blockNumber ||
      proof.blockHash.toLowerCase() !== provider.blockHash.toLowerCase() ||
      proof.source !== provider.source) {
    reasons.push("PROVIDER_PROVENANCE_MISMATCH");
  }

  const base = assessArbitrageRisk({
    quote: args.quote,
    provenance: [...args.provenance, proof],
    policy: args.policy,
    now,
  });
  return {
    ...base,
    approved: base.approved && reasons.length === 0,
    reasonCodes: [...new Set([...base.reasonCodes, ...reasons])],
    providerDeploymentId: provider.deploymentId,
    providerProtocol: provider.protocol,
  };
}
