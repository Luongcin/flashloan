# Acceptance Criteria

## Project-wide
- [ ] All live data has source, chain, block/time, and freshness metadata.
- [ ] Production mode cannot silently use fixtures or simulated data.
- [ ] All financial amounts use integer base units.
- [ ] Net P/L includes provider premium, DEX fees, gas, slippage, and execution costs.
- [ ] Every rejection includes machine-readable reason codes.
- [ ] Every simulation is tied to a block/state reference.
- [ ] Every execution requires authorization and policy checks.
- [ ] Realized profit requires a confirmed receipt and reconciliation.
- [ ] Secrets are absent from source control and logs.
- [ ] Emergency stop and bounded limits are tested.

## G1 Foundation
- [ ] Reproducible setup instructions.
- [ ] Pinned toolchain and dependency lockfile.
- [ ] CI runs formatting, lint, typecheck, and tests.
- [ ] Safe configuration example and secret scanning.

## G2 Live data
- [ ] Live chain ID and block reads verified on each enabled chain.
- [ ] Pool state is read from real contract addresses.
- [ ] Staleness and RPC failure tests pass.
- [ ] No mock data can appear as production live data.

## G3 Discovery
- [ ] Candidate includes reproducible pool/route evidence.
- [ ] Scanner discovers candidates from live snapshots rather than a hard-coded list.
- [ ] Unsupported or incomplete routes are rejected with reasons.

## G4 Profit/risk
- [ ] Net profit independently reconciles with test vectors.
- [ ] Cost assumptions are explicit and versioned.
- [ ] Risk thresholds are enforced before simulation/execution.

## G5 Contracts
- [ ] Provider callback and repayment invariants pass.
- [ ] Fuzz and fork tests pass for each enabled deployment target.
- [ ] Pause, access control, and bounded approvals are verified.

## G6/G7 Execution and rollout
- [ ] Testnet execution is authorized and receipt verified.
- [ ] Actual gas and realized P/L are reconciled.
- [ ] Monitoring, alerts, limits, and incident procedure are exercised.
- [ ] Mainnet activation has separate written owner approval.
