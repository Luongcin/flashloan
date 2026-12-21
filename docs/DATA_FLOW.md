# Data Flow and Opportunity Lifecycle

## Live data pipeline
1. Select enabled chain from M01.
2. M02 reads chain ID, latest block, pool state, token metadata, lending state, and gas quote.
3. Record source, contract address, block number/hash, retrieval time, and raw response reference.
4. M03 validates chain identity, decimals, response shape, freshness, block consistency, and anomalies.
5. M04 builds normalized market snapshots.
6. M05 scans configured strategies and emits candidates with evidence references.
7. M06 constructs and validates routes.
8. M07 calculates gross and net economics using integer arithmetic and explicit assumptions.
9. M08 applies hard risk limits and returns reason-coded decisions.
10. M09 simulates against a specified block/state and records gas and revert evidence.
11. M10 requires explicit authorization, rechecks preflight, then submits.
12. M12 waits for confirmed receipt, decodes events, verifies repayment, and reconciles actual P/L.
13. M13 persists each stage; M14 monitors health and alerts.

## State machine
`OBSERVED → VALIDATED → DISCOVERED → PRICED → RISK_CHECKED → SIMULATED → AUTHORIZED → SUBMITTED → CONFIRMED → RECONCILED`

Terminal alternatives: `REJECTED`, `EXPIRED`, `SIMULATION_FAILED`, `SUBMISSION_FAILED`, `REVERTED`, `RECONCILIATION_FAILED`.

## Required evidence per candidate
- Chain ID, block number/hash, observation time, and data source.
- Pool/router/provider contract addresses and protocol identifiers.
- Token addresses, decimals, and integer input/output amounts.
- Route legs and fee tiers.
- Gross output, provider premium, DEX fees, gas, slippage allowance, other costs, net P/L.
- Risk policy version and reason codes.
- Simulation block, parameters, result, gas estimate, and trace reference.

## Live/mock separation
Fixtures are allowed only in tests and explicitly labeled development demos. Production scanner configuration must fail closed when live RPC or required data is unavailable. It must never silently substitute fixture values. API responses must include `dataMode` and provenance; production mode rejects `mock`.

## Cross-chain handling
Cross-chain candidates are research-only until a separate settlement design exists. They must include bridge/settlement costs, finality, delay, inventory, and counterparty risks. Never assume atomic execution across independent chains.
