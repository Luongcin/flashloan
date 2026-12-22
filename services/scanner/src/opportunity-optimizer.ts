import type { ArbitrageQuote } from "./profit-engine.js";
import type { LiveProviderQuote } from "./provider-quotes.js";
import type { ProviderRiskAssessment } from "./provider-risk.js";

export interface ProviderOpportunityCandidate {
  id: string;
  quote: ArbitrageQuote;
  providerQuote: LiveProviderQuote;
  risk: ProviderRiskAssessment;
}

export interface RankedProviderOpportunity extends ProviderOpportunityCandidate {
  groupKey: string;
  rank: number;
  winner: boolean;
}

export interface RejectedProviderOpportunity {
  id: string;
  reasonCodes: readonly string[];
}

export interface ProviderOpportunityRanking {
  ranked: readonly RankedProviderOpportunity[];
  rejected: readonly RejectedProviderOpportunity[];
  executionEnabled: false;
}

function routeIdentity(quote: ArbitrageQuote): string {
  return quote.hops.map((hop) =>
    [hop.pool, hop.tokenIn, hop.tokenOut].map((value) => value.toLowerCase()).join(":"),
  ).join("|");
}

/**
 * Compare only provider choices for the exact same chain, asset, amount,
 * route and pinned market block. Unapproved or inconsistent candidates are
 * excluded. This is ranking for research only, never transaction authorization.
 */
export function rankProviderOpportunities(
  candidates: readonly ProviderOpportunityCandidate[],
): ProviderOpportunityRanking {
  const rejected: RejectedProviderOpportunity[] = [];
  const groups = new Map<string, ProviderOpportunityCandidate[]>();
  const seenIds = new Set<string>();

  for (const candidate of candidates) {
    const reasons: string[] = [];
    const { quote, providerQuote, risk } = candidate;

    if (!candidate.id.trim()) reasons.push("CANDIDATE_ID_MISSING");
    if (seenIds.has(candidate.id)) reasons.push("DUPLICATE_CANDIDATE_ID");
    seenIds.add(candidate.id);
    if (!risk.approved) reasons.push(...risk.reasonCodes, "RISK_NOT_APPROVED");
    if (risk.providerDeploymentId !== providerQuote.deploymentId) reasons.push("RISK_PROVIDER_MISMATCH");
    if (providerQuote.executionEligible !== false) reasons.push("PROVIDER_EXECUTION_NOT_LOCKED");
    if (providerQuote.chainId !== quote.chainId) reasons.push("PROVIDER_CHAIN_MISMATCH");
    if (providerQuote.asset.toLowerCase() !== quote.startToken.toLowerCase()) reasons.push("PROVIDER_ASSET_MISMATCH");
    if (providerQuote.amount !== quote.amountIn) reasons.push("PROVIDER_AMOUNT_MISMATCH");
    if (providerQuote.blockNumber !== quote.blockNumber ||
        providerQuote.blockHash.toLowerCase() !== quote.blockHash.toLowerCase()) {
      reasons.push("PROVIDER_BLOCK_MISMATCH");
    }
    if (providerQuote.feeAmount === null || providerQuote.feeAmount !== quote.flashloanPremium) {
      reasons.push("PROVIDER_FEE_MISMATCH");
    }
    if (providerQuote.liquidity < quote.amountIn) reasons.push("PROVIDER_CAPACITY_INSUFFICIENT");
    if (quote.netProfit <= 0n) reasons.push("NON_POSITIVE_NET_PROFIT");

    if (reasons.length) {
      rejected.push({ id: candidate.id, reasonCodes: [...new Set(reasons)] });
      continue;
    }

    const key = [
      quote.chainId,
      quote.startToken.toLowerCase(),
      quote.amountIn.toString(),
      quote.blockNumber.toString(),
      quote.blockHash.toLowerCase(),
      routeIdentity(quote),
    ].join("::");
    const group = groups.get(key) ?? [];
    group.push(candidate);
    groups.set(key, group);
  }

  const ranked: RankedProviderOpportunity[] = [];
  for (const [groupKey, group] of groups) {
    group.sort((a, b) => {
      if (a.quote.netProfit !== b.quote.netProfit) return a.quote.netProfit > b.quote.netProfit ? -1 : 1;
      if (a.quote.flashloanPremium !== b.quote.flashloanPremium) return a.quote.flashloanPremium < b.quote.flashloanPremium ? -1 : 1;
      if (a.quote.gasCost !== b.quote.gasCost) return a.quote.gasCost < b.quote.gasCost ? -1 : 1;
      return a.id.localeCompare(b.id);
    });
    group.forEach((candidate, index) => ranked.push({
      ...candidate,
      groupKey,
      rank: index + 1,
      winner: index === 0,
    }));
  }

  ranked.sort((a, b) => a.groupKey.localeCompare(b.groupKey) || a.rank - b.rank);
  rejected.sort((a, b) => a.id.localeCompare(b.id));
  return { ranked, rejected, executionEnabled: false };
}
