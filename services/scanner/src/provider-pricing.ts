import type { CycleCandidate } from "./market-graph.js";
import { quoteArbitrage, type ArbitrageQuote, type PoolFeeConfig } from "./profit-engine.js";
import type { LiveProviderQuote } from "./provider-quotes.js";

export type ProviderPricingResult =
  | { status: "priced"; quote: ArbitrageQuote; providerQuote: LiveProviderQuote }
  | { status: "rejected"; reasonCodes: readonly string[] };

/**
 * Join a provider-specific on-chain quote to a same-block DEX cycle.
 * No universal fee conversion is used: the exact feeAmount returned by the
 * provider reader is passed into the integer-only profit engine.
 */
export function priceCycleWithProvider(args: {
  cycle: CycleCandidate;
  amountIn: bigint;
  providerQuote: LiveProviderQuote;
  poolFees: readonly PoolFeeConfig[];
  gasCostInStartToken: bigint;
  slippageBps: number;
  otherCostsInStartToken?: bigint;
  calculatedAt?: number;
}): ProviderPricingResult {
  const q = args.providerQuote;
  const reasons: string[] = [];
  if (args.amountIn <= 0n) reasons.push("INVALID_INPUT_AMOUNT");
  if (q.chainId !== args.cycle.chainId) reasons.push("PROVIDER_CHAIN_MISMATCH");
  if (q.asset.toLowerCase() !== args.cycle.startToken.toLowerCase()) reasons.push("PROVIDER_ASSET_MISMATCH");
  if (q.amount !== args.amountIn) reasons.push("PROVIDER_AMOUNT_MISMATCH");
  if (q.blockNumber !== args.cycle.blockNumber || q.blockHash.toLowerCase() !== args.cycle.blockHash.toLowerCase()) reasons.push("PROVIDER_BLOCK_MISMATCH");
  if (q.liquidity < args.amountIn) reasons.push("PROVIDER_CAPACITY_INSUFFICIENT");
  if (q.feeAmount === null) reasons.push("PROVIDER_FEE_UNAVAILABLE");
  if (q.reserveActive === false) reasons.push("PROVIDER_RESERVE_INACTIVE");
  if (q.reservePaused === true) reasons.push("PROVIDER_RESERVE_PAUSED");
  if (q.flashLoanEnabled === false) reasons.push("PROVIDER_FLASHLOAN_DISABLED");
  if (q.providerLive === false) reasons.push("PROVIDER_NOT_LIVE");
  if (q.executionEligible) reasons.push("UNEXPECTED_EXECUTION_ELIGIBILITY");
  if (reasons.length) return { status: "rejected", reasonCodes: [...new Set(reasons)] };

  try {
    const routePools = new Set(args.cycle.edges.map((edge) => edge.pool.toLowerCase()));
    const configuredPools = new Set(args.poolFees.map((fee) => fee.pool.toLowerCase()));
    if (configuredPools.size !== args.poolFees.length) {
      return { status: "rejected", reasonCodes: ["DUPLICATE_POOL_FEE_CONFIGURATION"] };
    }
    for (const pool of routePools) {
      if (!configuredPools.has(pool)) {
        return { status: "rejected", reasonCodes: ["POOL_FEE_CONFIGURATION_MISSING"] };
      }
    }
    for (const pool of configuredPools) {
      if (!routePools.has(pool)) {
        return { status: "rejected", reasonCodes: ["POOL_FEE_CONFIGURATION_NOT_IN_ROUTE"] };
      }
    }
    const quote = quoteArbitrage({
      cycle: args.cycle,
      amountIn: args.amountIn,
      poolFees: args.poolFees,
      // Exact provider fee is authoritative; bps is deliberately not inferred.
      flashloanPremiumBps: 0,
      flashloanFeeAmount: q.feeAmount!,
      gasCostInStartToken: args.gasCostInStartToken,
      slippageBps: args.slippageBps,
      ...(args.otherCostsInStartToken === undefined ? {} : { otherCostsInStartToken: args.otherCostsInStartToken }),
      ...(args.calculatedAt === undefined ? {} : { calculatedAt: args.calculatedAt }),
    });
    return { status: "priced", quote, providerQuote: q };
  } catch (error) {
    return {
      status: "rejected",
      reasonCodes: [error instanceof Error ? "QUOTE_REJECTED:" + error.message : "QUOTE_REJECTED:UNKNOWN"],
    };
  }
}
