# Module Specifications

All modules expose typed inputs/outputs, structured errors, health metrics, and tests. Interfaces are versioned; shared financial logic has one implementation.

| ID | Module | Inputs | Outputs | Key failure states |
|---|---|---|---|---|
| M01 | Chain Registry | Chain config | Chain capabilities and providers | Unknown/disabled chain |
| M02 | Data Collector | Chain, block policy, query | Raw on-chain observations | RPC timeout, rate limit |
| M03 | Data Validator | Raw observations | Validated normalized data | Stale, malformed, inconsistent |
| M04 | Market Engine | Validated pools/tokens/gas | Market snapshots | Missing liquidity/state |
| M05 | Opportunity Engine | Market snapshots, strategy config | Candidate opportunities | No route, unsupported protocol |
| M06 | Route Engine | Candidate, pool graph | Executable route description | Invalid path, insufficient liquidity |
| M07 | Profit Engine | Route, amount, fee/gas models | Gross/net P&L breakdown | Missing cost input, invalid quote |
| M08 | Risk Engine | Candidate, P&L, limits | Pass/reject with reason codes | Policy missing, limit exceeded |
| M09 | Simulation Engine | Tx plan, block reference | Simulation evidence | Revert, state drift, unavailable fork |
| M10 | Execution Engine | Approved simulation, authorization | Submission and receipt references | Unauthorized, nonce, RPC failure |
| M11 | Contract Layer | Loan parameters, route | Atomic execution and repayment | Callback/auth/repayment failure |
| M12 | Verification Engine | Receipt, events, pre-state | Verified realized outcome | Missing receipt, accounting mismatch |
| M13 | Storage & API | Domain records and queries | Durable records/API responses | Persistence or schema failure |
| M14 | Monitoring & Control | Health, metrics, policies | Alerts and controlled state changes | Stale monitor, invalid config |

## Required module contract
Each module must document:
1. Public TypeScript/Solidity interfaces and schema version.
2. Input validation and units.
3. Output guarantees and provenance.
4. Error codes and retryability.
5. Configuration and secret references.
6. Metrics, structured logs, and trace correlation.
7. Unit, integration, and failure-path tests.
8. Ownership and dependency graph.

## Boundary rules
- M07 is the sole canonical source for profit arithmetic.
- M08 consumes M07 outputs and applies policy; it does not recalculate P/L.
- M03 owns validation/freshness decisions; downstream modules may reject but may not relabel stale data as fresh.
- M10 is the only off-chain transaction submission boundary.
- M11 enforces on-chain authorization, callback validation, and repayment.
- M12 is the only authority for marking an execution as realized/verified.
