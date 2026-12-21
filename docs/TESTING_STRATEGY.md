# Testing Strategy

## Test layers
- **Static:** formatting, lint, TypeScript typecheck, Solidity static analysis.
- **Unit:** deterministic tests for normalization, route construction, fee models, P/L, risk rules, and state transitions.
- **Property/fuzz:** integer arithmetic bounds, rounding, token decimals, route invariants, callback validation, and repayment.
- **Integration:** RPC adapters, persistence, protocol adapters, and API contracts.
- **Fork:** pinned-block tests against supported chain state and deployed protocol contracts.
- **End-to-end:** discovery → quote → risk → simulation → authorized testnet execution → receipt reconciliation.
- **Security:** reentrancy, unauthorized callback, malicious token, stale state, manipulated quotes, gas griefing, and failed external calls.

## Financial correctness
- Use integer base units and explicit rounding direction.
- Test zero/maximum values, decimals mismatch, overflow boundaries, fee changes, gas volatility, and slippage.
- Independently verify net P/L test vectors.
- Include negative cases where gross profit is positive but net profit is negative.

## Data correctness
- Test RPC timeout, malformed response, chain ID mismatch, stale block, reorg, partial pool reads, and inconsistent block snapshots.
- Assert that fixtures cannot enter production mode.
- Assert provenance and freshness are present on every candidate.

## Contract correctness
- Test callback authorization and replay resistance.
- Test repayment including premium and revert when underfunded.
- Fuzz token/provider/router inputs.
- Run fork tests for every supported provider/chain pair before enabling it.

## CI requirements
Every pull request must pass formatting, lint, typecheck, unit tests, Solidity tests, and security checks applicable to changed files. Fork tests may run in a protected scheduled/manual workflow when RPC secrets are required. Never expose secrets in logs.

## Evidence
Store test command, commit SHA, environment/chain, pinned block, result, and relevant artifact reference. A green unit suite alone does not authorize mainnet execution.
