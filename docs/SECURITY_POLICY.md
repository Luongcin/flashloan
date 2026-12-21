# Security Policy

## Default posture
Read-only scanning by default. Signing and transaction submission are disabled unless explicitly configured and approved. Mainnet capital is disabled by default.

## Key and secret management
- Never commit private keys, seed phrases, API secrets, or production RPC credentials.
- Commit only placeholders in `.env.example`.
- Use separate read-only and execution credentials.
- Restrict signer permissions and use a dedicated signer boundary.
- Rotate exposed credentials immediately; treat accidental exposure as an incident.

## Smart contract requirements
- Validate flashloan callback caller, initiator, asset, amount, and expected premium.
- Restrict supported providers, routers, tokens, and strategy targets.
- Enforce repayment plus premium atomically; revert if repayment cannot be completed.
- Use bounded approvals and clear allowances where practical.
- Protect state-changing paths against reentrancy and unauthorized calls.
- Include pause/emergency-stop and safe admin controls.
- Avoid arbitrary external calls unless strictly constrained and audited.

## Transaction policy
- Explicit authorization required for every live execution or an owner-approved bounded policy.
- Enforce per-transaction and cumulative capital limits.
- Enforce minimum net profit after conservative costs.
- Enforce max gas, slippage, price impact, and deadline.
- Revalidate state immediately before submission.
- Fail closed on stale data, simulation failure, policy uncertainty, or monitoring outage.

## Threat model
Consider malicious tokens, fee-on-transfer/rebasing behavior, manipulated pool state, oracle manipulation, sandwich/MEV, stale RPC data, chain reorgs, compromised RPC, provider/router compromise, callback spoofing, nonce races, key compromise, and accounting mismatch.

## Incident response
Pause execution, revoke or disable compromised credentials, preserve logs and transaction evidence, assess affected contracts and funds, notify the owner, and resume only after root cause, remediation, and explicit approval.
