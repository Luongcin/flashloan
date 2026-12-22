import type { DataProvenance } from "../../../packages/domain/src/index.js";
import type { CycleCandidate } from "./market-graph.js";
import type { PoolFeeConfig } from "./profit-engine.js";
import type { LiveProviderQuote } from "./provider-quotes.js";
import type { RiskPolicy } from "./risk-engine.js";
import type { GasCostConversion } from "./gas-cost-converter.js";
import { assessProviderArbitrageRisk } from "./provider-risk.js";
import { priceCycleWithProvider } from "./provider-pricing.js";
import { rankProviderOpportunities, type ProviderOpportunityCandidate, type ProviderOpportunityRanking } from "./opportunity-optimizer.js";

export interface ProviderOpportunityInput {
  id: string;
  cycle: CycleCandidate;
  amountIn: bigint;
  providerQuote: LiveProviderQuote;
  poolFees: readonly PoolFeeConfig[];
  gasCostInStartToken?: bigint;
  gasCostConversion?: GasCostConversion;
  slippageBps: number;
  otherCostsInStartToken?: bigint;
  provenance: readonly DataProvenance[];
  providerProvenance: DataProvenance;
  policy: RiskPolicy;
  now?: number;
}

export interface ProviderOpportunityPipelineResult extends ProviderOpportunityRanking {
  pricingRejected: readonly { id: string; reasonCodes: readonly string[] }[];
  riskRejected: readonly { id: string; reasonCodes: readonly string[] }[];
}

/**
 * Orchestrate price -> provider-aware risk -> comparable provider ranking.
 * Inputs must come from live, block-pinned market and provider readers.
 * This pipeline does not fetch markets, simulate transactions, or execute.
 */
export function evaluateProviderOpportunityCandidates(
  inputs: readonly ProviderOpportunityInput[],
): ProviderOpportunityPipelineResult {
  const priced: ProviderOpportunityCandidate[] = [];
  const pricingRejected: { id: string; reasonCodes: readonly string[] }[] = [];
  const riskRejected: { id: string; reasonCodes: readonly string[] }[] = [];

  for (const input of inputs) {
    const gasConversion = input.gasCostConversion;
    if (gasConversion && (gasConversion.executionEnabled !== false ||
      gasConversion.chainId !== input.cycle.chainId ||
      gasConversion.blockNumber !== input.cycle.blockNumber ||
      gasConversion.blockHash.toLowerCase() !== input.cycle.blockHash.toLowerCase() ||
      gasConversion.startToken.toLowerCase() !== input.cycle.startToken.toLowerCase())) {
      pricingRejected.push({ id: input.id, reasonCodes: ["GAS_COST_CONVERSION_PROVENANCE_MISMATCH"] });
      continue;
    }
    const gasCostInStartToken = gasConversion?.startTokenGasCost ?? input.gasCostInStartToken;
    if (gasCostInStartToken === undefined) {
      pricingRejected.push({ id: input.id, reasonCodes: ["GAS_COST_CONVERSION_REQUIRED"] });
      continue;
    }
    const pricing = priceCycleWithProvider({
      cycle: input.cycle,
      amountIn: input.amountIn,
      providerQuote: input.providerQuote,
      poolFees: input.poolFees,
      gasCostInStartToken,
      slippageBps: input.slippageBps,
      ...(input.otherCostsInStartToken === undefined ? {} : { otherCostsInStartToken: input.otherCostsInStartToken }),
      ...(input.now === undefined ? {} : { calculatedAt: input.now }),
    });
    if (pricing.status === "rejected") {
      pricingRejected.push({ id: input.id, reasonCodes: pricing.reasonCodes });
      continue;
    }

    const risk = assessProviderArbitrageRisk({
      quote: pricing.quote,
      providerQuote: pricing.providerQuote,
      provenance: input.provenance,
      providerProvenance: input.providerProvenance,
      policy: input.policy,
      ...(input.now === undefined ? {} : { now: input.now }),
    });
    if (!risk.approved) riskRejected.push({ id: input.id, reasonCodes: risk.reasonCodes });

    priced.push({
      id: input.id,
      quote: pricing.quote,
      providerQuote: pricing.providerQuote,
      risk,
    });
  }

  const ranking = rankProviderOpportunities(priced);
  return {
    ...ranking,
    pricingRejected: pricingRejected.sort((a, b) => a.id.localeCompare(b.id)),
    riskRejected: riskRejected.sort((a, b) => a.id.localeCompare(b.id)),
  };
}
