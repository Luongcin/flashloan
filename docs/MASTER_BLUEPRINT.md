# Flashloan — Master Blueprint

**Status:** Architecture baseline v1.0  
**Repository:** `Luongcin/flashloan`  
**Default branch:** `main`

## 1. Mission and scope

Build an independent, multi-chain EVM flashloan research and execution system that discovers opportunities from verifiable live on-chain data, calculates realistic net profitability, simulates transactions, executes only with explicit authorization, and verifies outcomes from on-chain receipts.

Supported initial networks: Ethereum, Arbitrum, Base, BNB Chain, Polygon, Optimism, and Avalanche. Each chain has an independent execution context. Cross-chain routes are not atomic flashloan transactions; bridge, settlement, latency, and custody risks must be modeled separately.

## 2. Non-negotiable principles

- Never present fixtures, mock feeds, cached examples, or fabricated values as live opportunities.
- Every market datum must carry chain, source, block number or timestamp, retrieval time, and freshness status.
- Distinguish discovered, simulated, submitted, confirmed, and realized opportunities.
- Calculate net profit after provider premium, gas, DEX fees, slippage, and execution costs.
- No transaction is submitted without explicit authorization, configured limits, and successful preflight checks.
- No production capital is enabled by default.
- No module is complete without tests, documented interfaces, and observable failure states.
- Do not claim success without source evidence, test output, or transaction receipt.

## 3. System architecture

1. **Chain registry:** chain metadata, RPC configuration, finality and capability checks.
2. **Data collection:** RPC, pool state, token metadata, lending liquidity, gas, and protocol events.
3. **Data validation:** source integrity, freshness, decimal normalization, block consistency, and anomaly rejection.
4. **Market intelligence:** normalized token/pool state and market snapshots.
5. **Opportunity discovery:** arbitrage, triangular arbitrage, cross-DEX, liquidation, and multi-hop candidates.
6. **Route engine:** route construction, pool constraints, liquidity and token-path validation.
7. **Profit engine:** gross and net P/L with provider fee, gas, pool fees, slippage, and conservative execution assumptions.
8. **Risk engine:** liquidity, price impact, stale data, reorg, MEV, revert, token, protocol, and chain risks.
9. **Simulation engine:** fork/state simulation and transaction preflight.
10. **Execution engine:** authorization gate, nonce/gas policy, transaction construction, submission, and retry policy.
11. **Contract layer:** flashloan receiver, provider adapters, DEX adapters, repayment enforcement, and emergency controls.
12. **Verification:** receipt/event decoding, repayment confirmation, realized P/L reconciliation, and audit trail.
13. **Storage/API:** persistent market snapshots, opportunities, simulations, executions, and query interfaces.
14. **Monitoring/control:** health, alerts, configuration, strategy switches, limits, and emergency stop.

## 4. Canonical opportunity lifecycle

`OBSERVED → VALIDATED → DISCOVERED → PRICED → RISK_CHECKED → SIMULATED → AUTHORIZED → SUBMITTED → CONFIRMED → RECONCILED`

Any failed validation, risk check, simulation, or authorization moves the candidate to a terminal rejected/expired state with a reason. A candidate is not a realized profit until reconciled against a confirmed receipt and actual costs.

## 5. Strategy scope

- Same-chain cross-DEX arbitrage.
- Triangular arbitrage.
- Multi-hop route arbitrage.
- Lending-protocol liquidation where eligibility and incentives are verified.
- MEV-aware transaction protection and execution policy.
- Flashloan provider and asset selection optimization.

Cross-chain opportunity research may be added, but it must include bridge fees, bridge liquidity, finality, settlement delay, counterparty/custody, and inventory requirements. It must not be described as an atomic cross-chain flashloan.

## 6. Module contracts

Each module must document: purpose, inputs, outputs, error model, dependencies, configuration, observability, and tests. Shared calculations must have one canonical implementation; no duplicated profit or risk formulas.

## 7. Delivery gates

- **G0 — Baseline:** approve architecture, scope, interfaces, and safety constraints.
- **G1 — Foundation:** repository layout, toolchain, configuration, CI, linting, and test scaffolding.
- **G2 — Live data:** chain adapters, real RPC reads, provenance, freshness, and validation.
- **G3 — Discovery:** real pool scanning and candidate generation with reproducible evidence.
- **G4 — Economics and risk:** net-profit model, risk filters, and deterministic tests.
- **G5 — Contracts:** provider/DEX adapters, repayment guarantees, access controls, and fork/security tests.
- **G6 — Controlled execution:** simulation, explicit authorization, transaction submission on test networks, receipt verification.
- **G7 — Network rollout:** staged chain-by-chain enablement with monitoring and limits.

A gate passes only with reviewable code, test evidence, and documented acceptance results.

## 8. Security and operational controls

- Secrets and private keys must never be committed to Git.
- Separate read-only scanning credentials from signing/execution authority.
- Use allowlists for chains, providers, routers, tokens, and strategy configurations.
- Enforce minimum net-profit and maximum gas/slippage/price-impact thresholds.
- Enforce loan repayment plus premium within the same transaction.
- Include pause/emergency-stop controls and bounded approvals.
- Test adversarial token behavior, reentrancy, oracle manipulation, stale state, reorgs, and failed external calls.
- Start with local forks and testnets; mainnet execution remains disabled until separately approved.

## 9. Change control

All architecture changes require a written change request containing rationale, affected modules/interfaces, security impact, cost/complexity, tests, and migration implications. Update this baseline and the roadmap only after owner approval. Do not add modules merely to mirror team roles.

## 10. Evidence standard

Every reported live opportunity must include chain, block/time, source contracts/pools, route, input amount, gross profit, all cost assumptions, estimated net profit, freshness, simulation result, and reproducibility metadata. Every reported execution must include transaction hash, receipt status, decoded events, repayment result, and reconciled realized P/L.
