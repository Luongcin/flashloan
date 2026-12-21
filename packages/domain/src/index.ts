/**
 * Canonical domain primitives.
 * Amounts are integer base units; never use JS floating-point for token values.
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
  | "observed"
  | "validated"
  | "discovered"
  | "priced"
  | "risk_checked"
  | "simulated"
  | "authorized"
  | "submitted"
  | "confirmed"
  | "reconciled"
  | "rejected"
  | "expired"
  | "simulation_failed"
  | "submission_failed"
  | "reverted"
  | "reconciliation_failed";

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

export interface ProfitBreakdown {
  grossProfit: bigint;
  flashloanPremium: bigint;
  dexFees: bigint;
  gasCost: bigint;
  slippageAllowance: bigint;
  otherCosts: bigint;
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
