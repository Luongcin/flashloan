import type { Address, ChainId, Hex } from "../../domain/src/index.js";
import type { FlashloanProviderConfig } from "./provider-registry.js";

export interface ObservedLoanPool {
  providerId: string;
  chainId: ChainId;
  asset: Address;
  availableLiquidity: bigint;
  /** Fee observed or verified for this exact provider/asset pair, in basis points. */
  feeBps: number;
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
  feeBps: number;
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
 * Rank explicitly configured lending pools using same-block, fresh liquidity
 * observations. This is a planning function, not proof of executable liquidity.
 * It fails closed on stale or mismatched observations and never invents fees.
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
    if (seen.has(provider.id)) {
      rejected.push({ providerId: provider.id, reason: "DUPLICATE_PROVIDER_ID" });
      continue;
    }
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
    if (!observation.source.trim() || !Number.isInteger(observation.feeBps) || observation.feeBps < 0 || observation.feeBps > 10_000) {
      rejected.push({ providerId: provider.id, reason: "OBSERVED_FEE_INVALID" }); continue;
    }
    // Prefer the observed fee only when it agrees with the configured fee; disagreement is unsafe.
    if (observation.feeBps !== provider.feeBps) { rejected.push({ providerId: provider.id, reason: "FEE_SOURCE_DISAGREEMENT" }); continue; }
    const feeCost = request.amount * BigInt(observation.feeBps) / 10_000n;
    const netProfit = request.grossStrategyProfit - feeCost - request.gasCost - (request.otherCosts ?? 0n);
    ranked.push({
      providerId: provider.id, protocol: provider.protocol, feeBps: observation.feeBps,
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
