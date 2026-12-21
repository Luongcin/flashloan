# Delivery Roadmap

Baseline: architecture v1.0 in [MASTER_BLUEPRINT.md](MASTER_BLUEPRINT.md).

## Status
- G0 Architecture baseline: documented and committed.
- G1 Foundation: in progress.
- G2 Live data: in progress; read-only RPC calls and a V2-compatible block-pinned pool adapter are implemented, but live endpoint verification and broader adapters remain outstanding.
- G3 Opportunity discovery: not started.
- G4 Profit and risk: in progress; initial integer constant-product cycle quote and conservative net-profit model implemented, but fee/gas verification, freshness policy, risk thresholds, and CI evidence remain outstanding.
- G5 Contracts: in progress; provider registry plus an abstract callback/repayment receiver scaffold added. Provider deployment, adapter compatibility, Solidity compilation, fork tests, and security review remain outstanding.
- G6 Controlled execution: not started.
- G7 Staged network rollout: not started.

## Gates and exit criteria

### G0 — Baseline
- [x] Scope, architecture layers, strategy scope, lifecycle, security principles, and evidence standard documented.
- [ ] Owner review and approval recorded.

### G1 — Engineering foundation
- [x] Establish initial repository layout and package boundaries.
- [x] Set Node.js 22 minimum and TypeScript 5.9 dependency range.
- [ ] Pin exact Node.js, TypeScript, Solidity, Foundry, and package-manager versions.
- [x] Add TypeScript typecheck, domain unit tests, and CI workflow.
- [ ] Add formatting, lint, Solidity-test, and security-analysis workflows.
- [x] Add safe example configuration and secret ignore rules.
- [ ] Add strict environment-variable schema validation.
- [ ] Add contribution, local setup, and secret-handling documentation.
- Exit: clean install and all baseline checks pass in CI.

### G2 — Live data
- [x] Add initial seven-network chain registry and environment-based RPC configuration.
- [x] Add read-only JSON-RPC client for chain ID, block number, block header reads, and block-pinned `eth_call`.
- [x] Add chain identity probe that rejects mismatched RPC endpoints.
- [ ] Add retry/backoff, provider health scoring, and multi-source failover policy.
- [x] Implement an initial V2-compatible pool adapter with ABI validation and same-block reads.
- [x] Implement ERC-20 decimals/symbol metadata reader with block-pinned calls and ABI validation (unit tests added; CI execution pending).
- [ ] Add lending protocol adapters.
- [x] Read pool token addresses and reserves at a pinned block (adapter implemented; live RPC verification pending).
- [ ] Verify token metadata reads against configured live RPC endpoints; add live gas-data collection.
- [x] Attach chain, block number/hash, block timestamp, retrieval time, source label, and live-mode provenance to pool snapshots.
- [ ] Add centralized freshness policy and cross-source consistency checks.
- [ ] Reject stale, malformed, inconsistent, or unavailable data.
- Exit: reproducible live snapshots with source and block evidence; no mock fallback presented as live.

### G3 — Discovery
- [x] Add explicit operator-supplied pool registry with chain/address validation (no invented pool addresses).
- [x] Build directed token/pool graph from independently verified, same-block pool and token snapshots (unit tests added; CI execution pending).
- [x] Add bounded simple-cycle topology discovery (profitability not asserted; CI execution pending).\n- [ ] Add cross-DEX, triangular, and multi-hop candidate ranking with protocol fee models.
- [ ] Add liquidation eligibility discovery from supported lending protocols.
- [ ] Persist candidate evidence and rejection reasons.
- Exit: candidates reproducible from recorded on-chain state.

### G4 — Economics and risk
- [x] Add integer constant-product hop quotes with explicit per-pool fee configuration and conservative net-profit arithmetic (unit tests added; CI execution pending).\n- [ ] Verify protocol fee configurations and implement live gas-to-start-token conversion.\n- [ ] Add price-impact bounds and route-size optimization.
- [x] Add configurable flashloan premium basis-point input to the initial quote model (provider-specific verification pending).
- [x] Add initial fail-closed risk policy gate for chain allowlist, net profit, notional, gas, slippage, hops, and live provenance (unit tests added; CI execution pending).\n- [ ] Add richer risk scoring, correlated exposure controls, and protocol/token deny lists.
- [ ] Add property and regression tests and obtain CI execution evidence.
- Exit: independently checked net-profit calculations and explainable risk decisions.

### G5 — Contracts
- [x] Add explicit provider configuration and validation for chain, provider address, asset allowlist, fee source, interface version, and enablement.
- [x] Add normalized adapter interfaces and an abstract receiver scaffold with provider/initiator checks, active-loan binding, per-asset amount and premium caps, pause, exact repayment approval, and post-call repayment checks.
- [x] Add initial mock-provider Foundry tests for successful repayment, consumed allowance, premium cap, missing callback, and pause.
- [x] Add Foundry compile/test CI job; GitHub Actions run 87 compiled Solidity 0.8.24 and passed all 12 mock-provider tests.
- [x] Select Aave V3 single-asset `flashLoanSimple` as the first adapter target; official callback and repayment semantics documented (Ethereum deployment still requires live verification).
- [x] Implement an initial Aave V3 adapter using a configured PoolAddressesProvider, dynamic Pool resolution, pinned callback caller, normalized receiver callback, and exact repayment approval.
- [x] Add mock Aave Pool tests for callback forwarding, repayment, allowance cleanup, and unsolicited callback rejection (Foundry execution evidence pending).
- [x] Add read-only Ethereum Aave market probe: verify chain ID, provider code, dynamically resolved Pool address, Pool code, and pinned block provenance.
- [x] Add unit tests for the read-only Aave probe (3 tests); GitHub Actions run 87 passed all 36 JavaScript tests.
- [ ] Run the read-only probe against an operator-configured Ethereum RPC and record the actual Pool address, block hash, code sizes, and probe output.
- [x] Add receiver negative tests for spoofed initiator, wrong asset/amount, duplicate callback, missing callback, premium cap, and pause.
- [ ] Verify Ethereum chain ID, PoolAddressesProvider code, live `getPool()` result, Pool code/interface, reserve availability, and premium behavior through a read-only RPC/fork.
- [ ] Add fuzz, invariant, malicious-token, and fork tests; the current CI evidence covers 12 mock-provider tests only, not a live Aave fork.
- Exit: security review and test evidence for each enabled provider/chain pair. Registry validation alone does not enable a provider or prove deployment, liquidity, fee accuracy, or contract compatibility.

### G6 — Controlled execution
- [ ] Add deterministic simulation and preflight.
- [ ] Add explicit authorization and transaction policy gates.
- [ ] Execute only on local forks/testnets initially.
- [ ] Verify receipt, repayment, events, and realized P/L.
- Exit: complete auditable test execution lifecycle.

### G7 — Staged rollout
- [ ] Enable one chain/provider/strategy combination at a time.
- [ ] Configure capital, gas, slippage, and loss limits.
- [ ] Validate monitoring, alerts, pause, and incident runbooks.
- [ ] Require separate owner approval before any mainnet capital.
- Exit: operational sign-off per deployment target.

## Release rule
A phase is not complete because code exists. It is complete only after its exit criteria, CI evidence, and owner acceptance are recorded.
