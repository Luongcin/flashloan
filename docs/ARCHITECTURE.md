# System Architecture

## Runtime boundaries
The system is organized as a modular monolith initially, with independently testable packages. Split services only when load, reliability, or deployment isolation demonstrates a need.

## Logical components
| Component | Responsibility | Must not own |
|---|---|---|
| Chain Registry | Chain IDs, RPC endpoints, capabilities, finality | Strategy decisions |
| Data Collector | Read-only chain and protocol reads | Profit decisions |
| Data Validator | Freshness, provenance, normalization, consistency | Transaction signing |
| Market Engine | Normalized pools, tokens, market snapshots | Execution |
| Opportunity Engine | Candidate generation | Final P/L authority |
| Route Engine | Route and pool path construction | Fee policy |
| Profit Engine | Canonical gross/net P&L | Data ingestion |
| Risk Engine | Hard constraints and risk decisions | Signing keys |
| Simulation Engine | State-aware simulation and preflight | Live submission |
| Execution Engine | Authorization gate and transaction lifecycle | Discovery |
| Contract Layer | Atomic loan, swap, repayment, safety controls | Off-chain scanning |
| Verification Engine | Receipt and realized P/L reconciliation | Candidate invention |
| Storage/API | Persistence and query interfaces | Duplicated business logic |
| Monitoring/Control | Health, limits, pause, configuration | Bypassing authorization |

## Dependency direction
Data adapters → normalized domain types → market/opportunity/route → profit/risk → simulation → execution → verification. Contracts are called by execution and verified by receipt/event data. Shared domain types and utilities must not import higher-level packages.

## Domain records
- Chain: chainId, name, nativeCurrency, RPC configuration reference, finality policy, enabled state.
- MarketSnapshot: chainId, blockNumber, blockHash, observedAt, source, pools, gas quote, freshness.
- PoolState: chainId, address, protocol, token0, token1, reserves/liquidity, fee, blockNumber.
- Opportunity: stable ID, strategy, chainId, route, input asset/amount, snapshot references, lifecycle state.
- ProfitQuote: gross output, loan premium, pool fees, gas cost, slippage allowance, other costs, net profit, currency/valuation source.
- RiskDecision: pass/reject, reason codes, metrics, policy version.
- Simulation: block reference, transaction parameters, success/revert, gas estimate, trace/evidence reference.
- Execution: authorization, tx hash, receipt, status, realized costs and P/L.

## Consistency rules
- All amounts use integer base units; floating-point arithmetic is prohibited for token amounts and financial calculations.
- Every price must identify its source and timestamp/block.
- Block numbers and hashes are retained to detect reorg or mixed-state reads.
- Chain-specific addresses and decimals are never inferred from token symbols alone.
- No silent fallback from live source to fixture data.
