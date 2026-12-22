import type { Address, ChainId, Hex } from "../../domain/src/index.js";
import type { FlashloanProviderConfig } from "./provider-registry.js";

export interface ObservedLoanPool {
  providerId: string;
  chainId: ChainId;
  asset: Address;
  availableLiquidity: bigint;
  /** Live quote for this exact provider/asset/amount. Optional only when feeAmount is supplied. */
  feeBps?: number;
  /** Exact live fee amount for protocols whose fee is not a simple bps premium. */
  feeAmount?: bigint;
  blockNumber: bigint;
  blockHash: Hex;
  observedAt: number;
  source: string;
}

export interface LoanOptimizationRequest {
  chainId: ChainId;
  asset: Address;
  amount: bigint;
  grossStrategyProfit: bigint;
  gasCost: bigint;
  otherCosts?: bigint;
  referenceBlockNumber: bigint;
  referenceBlockHash: Hex;
  now?: number;
  maxObservationAgeMs: number;
}

export interface LoanOption {
  providerId: string;
  protocol: FlashloanProviderConfig["protocol"];
  feeBps?: number;
  feeCost: bigint;
  netProfit: bigint;
  availableLiquidity: bigint;
  blockNumber: bigint;
  blockHash: Hex;
}

export interface LoanOptimizationResult {
  selected: LoanOption | null;
  ranked: readonly LoanOption[];
  rejected: readonly { providerId: string; reason: string }[];
}

/**
 * Rank explicitly configured providers using same-block liquidity and a live
 * quote. AMM repayment and ERC-3156 lender fees must use exact feeAmount;
 * a static config fee is never substituted for a missing live quote.
 */
export function optimizeLoanSource(
  providers: readonly FlashloanProviderConfig[],
  observations: readonly ObservedLoanPool[],
  request: LoanOptimizationRequest
): LoanOptimizationResult {
  if (request.amount <= 0n) throw new RangeError("Loan amount must be positive");
  if (request.grossStrategyProfit < 0n || request.gasCost < 0n || (request.otherCosts ?? 0n) < 0n) {
    throw new RangeError("Profit and cost inputs must be non-negative");
  }
  if (!Number.isSafeInteger(request.maxObservationAgeMs) || request.maxObservationAgeMs < 0) {
    throw new RangeError("maxObservationAgeMs must be a non-negative safe integer");
  }
  const now = request.now ?? Date.now();
  if (!Number.isSafeInteger(now) || now <= 0) throw new RangeError("now must be a positive safe integer");

  const ranked: LoanOption[] = [];
  const rejected: { providerId: string; reason: string }[] = [];
  const seen = new Set<string>();
  for (const provider of providers) {
    if (seen.has(provider.id)) { rejected.push({ providerId: provider.id, reason: "DUPLICATE_PROVIDER_ID" }); continue; }
    seen.add(provider.id);
    if (!provider.enabled) { rejected.push({ providerId: provider.id, reason: "PROVIDER_DISABLED" }); continue; }
    if (provider.chainId !== request.chainId) { rejected.push({ providerId: provider.id, reason: "CHAIN_MISMATCH" }); continue; }
    if (!provider.supportedAssets.some((a) => a.toLowerCase() === request.asset.toLowerCase())) {
      rejected.push({ providerId: provider.id, reason: "ASSET_UNSUPPORTED" }); continue;
    }
    if (!Number.isInteger(provider.feeBps) || provider.feeBps < 0 || provider.feeBps > 10_000 || !provider.feeSource.trim()) {
      rejected.push({ providerId: provider.id, reason: "FEE_CONFIGURATION_INVALID" }); continue;
    }
    const matches = observations.filter((o) => o.providerId === provider.id && o.chainId === request.chainId && o.asset.toLowerCase() === request.asset.toLowerCase());
    if (matches.length !== 1) { rejected.push({ providerId: provider.id, reason: matches.length ? "OBSERVATION_AMBIGUOUS" : "OBSERVATION_MISSING" }); continue; }
    const observation = matches[0]!;
    if (observation.availableLiquidity < 0n) { rejected.push({ providerId: provider.id, reason: "LIQUIDITY_INVALID" }); continue; }
    if (observation.availableLiquidity < request.amount) { rejected.push({ providerId: provider.id, reason: "INSUFFICIENT_LIQUIDITY" }); continue; }
    if (observation.blockNumber !== request.referenceBlockNumber || observation.blockHash.toLowerCase() !== request.referenceBlockHash.toLowerCase()) {
      rejected.push({ providerId: provider.id, reason: "BLOCK_MISMATCH" }); continue;
    }
    if (!Number.isSafeInteger(observation.observedAt) || observation.observedAt <= 0 || now - observation.observedAt < 0 || now - observation.observedAt > request.maxObservationAgeMs) {
      rejected.push({ providerId: provider.id, reason: "OBSERVATION_STALE_OR_INVALID" }); continue;
    }
    if (!observation.source.trim()) { rejected.push({ providerId: provider.id, reason: "OBSERVATION_SOURCE_MISSING" }); continue; }

    let feeCost: bigint;
    let feeBps: number | undefined;
    const exactQuoteRequired = provider.feeModel === "amm_repayment_formula" || provider.feeModel === "erc3156_lender_quote";
    if (observation.feeAmount !== undefined) {
      if (observation.feeAmount < 0n) { rejected.push({ providerId: provider.id, reason: "OBSERVED_FEE_INVALID" }); continue; }
      feeCost = observation.feeAmount;
      feeBps = observation.feeBps;
    } else {
      if (exactQuoteRequired) { rejected.push({ providerId: provider.id, reason: "EXACT_LIVE_FEE_QUOTE_REQUIRED" }); continue; }
      if (!Number.isInteger(observation.feeBps) || observation.feeBps! < 0 || observation.feeBps! > 10_000) {
        rejected.push({ providerId: provider.id, reason: "OBSERVED_FEE_INVALID" }); continue;
      }
      // Retain strict consistency for legacy bps-only providers; new exact quotes
      // are authoritative at the pinned block and need not match a config hint.
      if (observation.feeBps !== provider.feeBps) { rejected.push({ providerId: provider.id, reason: "FEE_SOURCE_DISAGREEMENT" }); continue; }
      feeBps = observation.feeBps;
      feeCost = request.amount * BigInt(feeBps) / 10_000n;
    }
    const netProfit = request.grossStrategyProfit - feeCost - request.gasCost - (request.otherCosts ?? 0n);
    ranked.push({
      providerId: provider.id, protocol: provider.protocol,
      ...(feeBps === undefined ? {} : { feeBps }),
      feeCost, netProfit, availableLiquidity: observation.availableLiquidity,
      blockNumber: observation.blockNumber, blockHash: observation.blockHash
    });
  }
  ranked.sort((a, b) => a.netProfit === b.netProfit
    ? (a.feeCost === b.feeCost ? a.providerId.localeCompare(b.providerId) : a.feeCost < b.feeCost ? -1 : 1)
    : a.netProfit > b.netProfit ? -1 : 1);
  const profitable = ranked.filter((item) => item.netProfit > 0n);
  return { selected: profitable[0] ?? null, ranked, rejected };
}
