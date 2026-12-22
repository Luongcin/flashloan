# Flashloan Delivery Roadmap

**Baseline:** [MASTER_BLUEPRINT.md](MASTER_BLUEPRINT.md) v1.0  
**Repository:** `Luongcin/flashloan`  
**Working branch:** `feature/control-panel-foundation`  
**Delivery policy:** complete and verify the system in GitHub first; do not create further Vercel deployments during development. The existing Vercel preview is parked and is not evidence of a working backend.

## 1. Product outcome

Deliver one coherent, operator-controlled Flashloan system that:

1. Connects to explicitly configured EVM RPC endpoints and proves chain identity.
2. Reads real on-chain pool, token, lending, and gas data at reproducible block references.
3. Discovers routes from those live snapshots; never fabricates or silently substitutes demo opportunities.
4. Calculates conservative net profit in integer base units, including every material fee and cost.
5. Rejects stale, incomplete, inconsistent, unsupported, or risky candidates with machine-readable reasons.
6. Simulates candidates on pinned local forks before any execution is possible.
7. Uses audited/verified provider and DEX adapters with strict callback, repayment, access-control, and pause invariants.
8. Requires explicit authorization and bounded policy checks for any testnet transaction.
9. Verifies receipts and reconciles actual gas, repayment, and realized P/L.
10. Exposes these functions through a usable Control Center with clear system health, evidence, configuration, and safe controls.

**Safety defaults:** read-only scanning; execution disabled; no private keys or seed phrases in the application; no mainnet capital; no fake live data. Cross-chain routes are research-only until bridge, settlement, finality, inventory, and counterparty risks are modeled. They are not atomic flashloan transactions.

## 2. Current verified baseline (2026-12-22)

| Area | Current evidence | Status |
|---|---|---|
| Architecture and scope | Master blueprint and module specifications committed | Documented |
| Scanner foundation | Read-only RPC client, chain registry, V2 pool adapter, token metadata, graph and bounded cycle discovery, quote and risk modules | Implemented; live end-to-end proof outstanding |
| Aave discovery | Read-only provider/Pool/reserve probes and tests | Implemented; operator RPC live evidence outstanding |
| Solidity foundation | Receiver scaffold, Aave V3 adapter, mock-provider tests | Implemented; mock CI passes; live fork/security evidence outstanding |
| Control Center | Local backend foundation and static responsive preview | Foundation only; end-to-end integration outstanding |
| CI | CI run #118, commit `dfc0bc15d9f0ed673a666f2c373fb96ad621941e`, successful | Verified for configured CI jobs |
| GitHub Pages preview | Run #2 at the same commit failed | Not accepted; inspect and fix separately |
| Vercel | One existing static preview deployment | Parked; no further deployment until final release |

A green CI run proves only the jobs that actually ran. It does not prove live RPC connectivity, market liquidity, profitable opportunities, fork execution, production security, or mainnet readiness.

## 3. Dependency order

`G0 → G1 → G2 → G3 → G4 → G5 → G6 → G7 → G8`

- G2 is the data foundation for discovery; G3 cannot use fixture-only data as production evidence.
- G4 consumes validated snapshots and route candidates; it must not invent fee or gas assumptions.
- G5 contract work can progress in parallel with read-only data work, but no provider is enabled until its own deployment, compatibility, fork, and security gates pass.
- G6 depends on G2–G5 and adds simulation, authorization, controlled testnet execution, and reconciliation.
- G7 integrates the modules into a reliable operator workflow and proves failure handling.
- G8 is final release, operational acceptance, and the single planned Vercel deployment.

Do not skip a gate because a later screen or module appears complete.

## 4. Delivery gates and exact exit criteria

### G0 — Scope and architecture lock
**Current status:** baseline documented; owner acceptance not recorded.

- [x] Mission, supported chain scope, lifecycle, modules, strategies, and safety rules documented.
- [x] Evidence standard and change-control process documented.
- [ ] Record owner acceptance of architecture v1.0 and this delivery order.
- [ ] Freeze initial release scope: one chain, one provider, one supported pool/DEX family, and one strategy for first end-to-end proof. Other chains and strategies remain disabled until separately qualified.

**Exit:** signed-off baseline and a deliberately narrow first release target. No silent scope expansion.

### G1 — Engineering foundation
**Current status:** initial foundation and CI exist; hardening remains.

- [x] Repository/package boundaries and initial TypeScript/Solidity projects.
- [x] CI typecheck/unit/Solidity checks and safe example configuration.
- [x] Secret ignore rules and initial setup/contribution documentation.
- [ ] Pin exact runtime, compiler, Foundry, package manager, and dependency versions; commit lockfiles.
- [ ] Add formatter, linter, strict environment schema validation, dependency audit, secret scanning, and Solidity static analysis.
- [ ] Standardize structured logs, error codes, config loading, and health/readiness checks.
- [ ] Ensure CI covers every package and changed-file security checks.

**Exit:** clean reproducible install; all mandatory quality/security jobs pass on the same commit.

### G2 — Real data and provenance
**Current status:** read-only primitives implemented; live verification and consistency policy incomplete.

- [x] Seven-chain registry with each chain disabled unless explicitly configured.
- [x] Read-only RPC client and chain-ID mismatch rejection.
- [x] Block-pinned V2 pool reads and ERC-20 metadata reader.
- [x] Aave V3 provider/Pool and reserve read-only probes.
- [ ] Add strict environment and RPC endpoint validation, timeouts, bounded retries/backoff, circuit breakers, provider health, and controlled failover.
- [ ] Implement a central freshness policy with maximum block age/time age per chain and data class.
- [ ] Verify block hash consistency across every read in a snapshot; detect reorgs and partial reads.
- [ ] Add live gas/base-fee data and token decimal/metadata verification.
- [ ] Add supported lending-protocol adapters and distinguish available liquidity from mere contract presence.
- [ ] Run read-only probes against operator-configured RPCs and save redacted evidence: chain ID, block number/hash, source contract addresses, timestamps, and result.
- [ ] Reject stale, malformed, inconsistent, unsupported, or unavailable sources; never fall back to mock data in live mode.

**Exit:** repeatable live snapshots with provenance and freshness; negative tests prove fail-closed behavior. A public RPC response alone is not a production reliability guarantee.

### G3 — Discovery and route construction
**Current status:** operator-supplied pool registry and topology discovery implemented; live candidate pipeline incomplete.

- [x] Validate operator-supplied pool addresses and chain identity.
- [x] Build directed token/pool graph from same-chain, same-block snapshots.
- [x] Discover bounded simple cycles (topology only; not a profit claim).
- [ ] Implement protocol-specific pool adapters and verified fee models for the first release target.
- [ ] Connect live snapshot ingestion to graph refresh and candidate generation.
- [ ] Implement route constraints: supported tokens, pool uniqueness, hop bounds, liquidity floor, token compatibility, and unsupported-token rejection.
- [ ] Rank and deduplicate candidates without presenting gross quote as net opportunity.
- [ ] Persist candidate inputs, pool addresses, block references, route path, and rejection reason codes.
- [ ] Add deterministic replay from stored snapshot evidence.
- [ ] Add triangular and multi-hop route coverage after the first cross-DEX path is proven; liquidation is a separate protocol-qualified strategy.

**Exit:** a candidate can be independently regenerated from recorded real on-chain state, with complete route evidence and explicit unsupported/rejection reasons.

### G4 — Profit, optimization, and risk
**Current status:** initial V2 integer quote and fail-closed risk gate implemented; validation against real fee/gas conditions incomplete.

- [x] Use bigint/base-unit arithmetic for initial constant-product V2 route quoting.
- [x] Model explicit pool fee and configurable flashloan premium inputs.
- [x] Deduct gas and configured costs in the initial net-profit model.
- [x] Add initial fail-closed checks for provenance, allowlists, notional, gas, slippage, hops, and minimum net profit.
- [ ] Verify every fee source against deployed protocol configuration and version it.
- [ ] Convert gas cost into the route's start token using a timestamp/block-consistent price source and conservative rounding.
- [ ] Model price impact, minimum liquidity, route-size optimization, and adverse execution bounds.
- [ ] Model provider premium and asset eligibility per provider/chain; do not use a generic premium as a live fact.
- [ ] Add token/protocol deny lists, correlated exposure limits, volatility and MEV/revert risk, and configurable safety margins.
- [ ] Add independent financial test vectors, property tests, rounding-boundary tests, and regression tests.
- [ ] Return a transparent cost breakdown and machine-readable risk decision for every candidate.

**Exit:** independent calculations reconcile; a positive gross route with negative or uncertain net profit is rejected; no candidate reaches simulation without passing the risk gate.

### G5 — Flashloan contracts and provider qualification
**Current status:** receiver scaffold, Aave V3 adapter, and mock tests exist; deployment/fork/security qualification incomplete.

- [x] Define normalized provider adapter/callback interface.
- [x] Add receiver checks for provider, initiator, asset, amount, active loan, premium cap, pause, and repayment.
- [x] Add initial Aave V3 single-asset adapter using configured provider and dynamic Pool resolution.
- [x] Add mock-provider and negative callback tests; CI has passed the current Solidity mock suite.
- [ ] Verify exact deployed provider/Pool addresses and ABI/interface on the chosen chain using pinned live RPC evidence.
- [ ] Run fork tests against actual deployed Aave contracts, reserves, available liquidity, premium, callback, and repayment.
- [ ] Add fuzz/invariant tests, malicious ERC-20 behavior, reentrancy, forced revert, callback replay, and allowance edge cases.
- [ ] Add DEX/router adapters with strict target and calldata validation; do not allow arbitrary external calls.
- [ ] Obtain independent security review before any real-value execution.
- [ ] Qualify each provider/chain/asset tuple separately and keep all unqualified tuples disabled.

**Exit:** provider/chain-specific evidence, passing fork/fuzz/security gates, and written qualification record. Mock tests do not qualify a live provider.

### G6 — Simulation and controlled execution
**Current status:** not implemented as a complete lifecycle.

- [ ] Build deterministic transaction plans from a validated candidate, quote, risk decision, and contract configuration.
- [ ] Simulate on a pinned local fork and capture state/block reference, traces, gas, revert data, events, and balance deltas.
- [ ] Add preflight checks for chain, contract code, provider status, asset liquidity, allowance, deadline, nonce, gas cap, slippage, and expected repayment.
- [ ] Make authorization a separate explicit action with candidate ID, simulation ID, expiry, and policy version.
- [ ] Keep execution disabled by default; no signing key in scanner or browser.
- [ ] First execute only on a local fork, then a testnet with a dedicated low-value signer and strict limits.
- [ ] Verify transaction receipt, status, emitted events, loan repayment, token balances, gas used, and realized P/L.
- [ ] Add idempotency, duplicate-submission protection, timeout/replacement handling, and reconciliation for uncertain outcomes.
- [ ] Test pause and emergency-stop behavior end to end.

**Exit:** one fully auditable testnet lifecycle from real-data candidate to authorized transaction and receipt reconciliation. No mainnet capital.

### G7 — Control Center and operational integration
**Current status:** UI/backend foundation exists; system integration and operator acceptance incomplete.

- [x] Establish dark responsive Control Center UI foundation and local backend scaffold.
- [x] Add encrypted-at-rest RPC configuration foundation and chain identity validation in backend.
- [x] Keep the public static preview read-only and clearly label backend-required capabilities.
- [ ] Connect UI to typed backend APIs for system health, RPC status, chains, scanner, opportunities, risk, simulation, contract/provider status, and audit history.
- [ ] Show provenance, block age, source, data mode, and stale/error state on every live-data view.
- [ ] Add explicit labels for OBSERVED, VALIDATED, DISCOVERED, PRICED, RISK_CHECKED, SIMULATED, AUTHORIZED, SUBMITTED, CONFIRMED, and RECONCILED.
- [ ] Make every control functional, accessible, mobile-usable, and stateful; provide loading, success, empty, offline, and error states.
- [ ] Add role/permission checks, session protection, CSRF/origin protections where applicable, rate limits, audit logs, and secure deployment configuration.
- [ ] Add operator configuration validation, safe defaults, confirmation for high-impact changes, and a visible emergency stop.
- [ ] Run end-to-end tests for normal, stale-data, RPC-down, rejected-candidate, simulation-failure, unauthorized, and emergency-stop flows.
- [ ] Do not expose RPC credentials or secrets to browser code, public static hosting, logs, or API responses.

**Exit:** the operator can understand system state and evidence, configure read-only sources safely, inspect candidate/rejection/simulation history, and exercise all controls without dead buttons or hidden mock states.

### G8 — Release qualification and deployment
**Current status:** not started.

- [ ] Complete G0–G7 exit criteria and publish a gate evidence matrix tied to commit SHA and CI runs.
- [ ] Resolve all critical/high security findings and document accepted residual risks.
- [ ] Verify backup/restore, monitoring, alert delivery, incident response, rollback, and emergency stop.
- [ ] Confirm all production chain/provider/asset/strategy combinations remain disabled unless individually qualified.
- [ ] Obtain owner acceptance for release scope and hosting/security posture.
- [ ] Perform one final deployment only after the system and tests are complete; verify domain, TLS, health, API behavior, logs, and rollback.
- [ ] Keep mainnet transaction execution disabled. Any future mainnet enablement requires separate written approval and a dedicated release gate.

**Exit:** reproducible release artifact, passing CI and end-to-end evidence, operational sign-off, and verified final deployment. Deployment itself does not imply trading readiness.

## 5. Control Center navigation and feature map

The final Control Center must present one consistent workflow:

1. **Overview:** system health, active chain connections, latest verified block, scanner status, risk/incident alerts.
2. **Connections:** configure/test RPC endpoints; show chain-ID verification and freshness without revealing credentials.
3. **Chains & providers:** supported/disabled state, contract verification evidence, reserve/liquidity status, qualification status.
4. **Scanner:** scan status, configured pool sources, last scan block, errors and coverage.
5. **Opportunities:** candidate route, pool path, input/output, gross/net breakdown, provenance, freshness, rejection reasons.
6. **Risk:** thresholds, policy version, decision explanations, deny lists, exposure limits.
7. **Simulation:** pinned fork/state, result, traces, gas, revert reason, expected repayment.
8. **Execution:** disabled by default; authorization and testnet-only controls only after G6.
9. **History & audit:** immutable event trail, receipts, reconciled P/L, configuration changes, operator actions.
10. **Settings & emergency controls:** permissions, secrets-safe configuration, limits, pause/stop, backup and recovery.

A screen is not complete until its actions are connected to real backend behavior or explicitly marked unavailable. Never use decorative controls that appear actionable.

## 6. First-release scope and deferred expansion

**First end-to-end target:** one chain + one verified flashloan provider + one verified DEX/pool family + same-chain cross-DEX arbitrage + local-fork simulation + testnet-only execution.

**After first-release proof:** add more chains, DEX families, triangular/multi-hop strategies, liquidation, MEV-aware execution, and cross-chain research one qualification unit at a time. Do not enable all seven chains merely because they exist in the registry.

## 7. Evidence and gate tracking

For every gate, record:

- Gate and criterion ID.
- Commit SHA and pull request.
- Exact CI workflow/run/job and result.
- Test command and test count.
- For live/fork evidence: chain ID, provider, contract addresses, pinned block number/hash, retrieval timestamp, and redacted output/artifact.
- Known limitations, rejected assumptions, and unresolved risks.
- Owner acceptance and date.

Use these states consistently: `NOT_STARTED`, `IN_PROGRESS`, `BLOCKED`, `IMPLEMENTED_UNVERIFIED`, `VERIFIED`, `ACCEPTED`. Do not mark a checkbox complete from code presence alone.

## 8. Release rules

- A phase cannot be skipped and later declared complete retroactively.
- A failing workflow is a blocker for the feature it validates; unrelated preview hosting failures must be tracked separately.
- A test that uses mocks must be labeled as a mock test.
- A live RPC probe proves read access and contract observations only; it does not prove an opportunity is profitable or executable.
- A simulation is not a transaction; a submitted transaction is not a confirmed transaction; a confirmed transaction is not realized profit until reconciled.
- No production or mainnet execution without explicit owner approval, security review, and provider/chain qualification.
- No further Vercel deployment until G8; GitHub remains the source of truth during development.
