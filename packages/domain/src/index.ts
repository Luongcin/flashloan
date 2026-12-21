/**
 * Canonical domain primitives.
 * Token amounts and financial calculations use integer base units only.
 */
export type Hex = `0x${string}`;
export type Address = Hex;
export type ChainId = number;
export type UnixMillis = number;
export type DataMode = "live" | "fixture";

export interface DataProvenance {
  chainId: ChainId;
  blockNumber: bigint;
  blockHash: Hex;
  observedAt: UnixMillis;
  retrievedAt: UnixMillis;
  source: string;
  mode: DataMode;
}

export type OpportunityStatus =
  | "observed" | "validated" | "discovered" | "priced" | "risk_checked"
  | "simulated" | "authorized" | "submitted" | "confirmed" | "reconciled"
  | "rejected" | "expired" | "simulation_failed" | "submission_failed"
  | "reverted" | "reconciliation_failed";

export interface TokenRef {
  chainId: ChainId;
  address: Address;
  decimals: number;
  symbol?: string;
}

export interface RouteLeg {
  chainId: ChainId;
  protocol: string;
  pool: Address;
  tokenIn: Address;
  tokenOut: Address;
  feeBps?: number;
}

export interface OpportunityCandidate {
  id: string;
  strategy: "cross_dex" | "triangular" | "multi_hop" | "liquidation";
  chainId: ChainId;
  status: OpportunityStatus;
  inputToken: TokenRef;
  inputAmount: bigint;
  route: readonly RouteLeg[];
  provenance: readonly DataProvenance[];
}

export interface ProfitInputs {
  grossProfit: bigint;
  flashloanPremium: bigint;
  dexFees: bigint;
  gasCost: bigint;
  slippageAllowance: bigint;
  otherCosts: bigint;
}

export interface ProfitBreakdown extends ProfitInputs {
  netProfit: bigint;
  denomination: Address;
  calculatedAt: UnixMillis;
  modelVersion: string;
}

export interface RiskDecision {
  approved: boolean;
  reasonCodes: readonly string[];
  policyVersion: string;
  evaluatedAt: UnixMillis;
}

/** Calculate conservative net profit. All inputs must share one denomination. */
export function calculateNetProfit(input: ProfitInputs): bigint {
  const values = Object.values(input);
  if (values.some((value) => value < 0n)) {
    throw new RangeError("Profit inputs must be non-negative integer base units");
  }
  return input.grossProfit
    - input.flashloanPremium
    - input.dexFees
    - input.gasCost
    - input.slippageAllowance
    - input.otherCosts;
}

/** Fail closed: only fresh, live, internally consistent provenance is accepted. */
export function isUsableLiveProvenance(
  item: DataProvenance,
  now: UnixMillis,
  maxAgeMs: number,
): boolean {
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 0) {
    return false;
  }
  if (item.mode !== "live" || item.chainId <= 0 || item.blockNumber < 0n) return false;
  if (!item.source || !/^0x[0-9a-fA-F]{64}$/.test(item.blockHash)) return false;
  if (!Number.isSafeInteger(item.observedAt) || !Number.isSafeInteger(item.retrievedAt)) return false;
  if (item.observedAt > item.retrievedAt || item.retrievedAt > now) return false;
  return now - item.retrievedAt <= maxAgeMs;
}
