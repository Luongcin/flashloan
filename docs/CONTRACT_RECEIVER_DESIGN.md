# Contract receiver design — G5

## Scope and status

The repository contains a protocol-neutral adapter interface and an abstract receiver
base. This is a security scaffold, not a deployable or audited flashloan strategy.
No provider address, DEX router, token, fee, or chain is enabled by this source.

## Callback and repayment invariants

1. Only the owner can request a loan; requests are blocked while paused.
2. The receiver is bound to one immutable provider adapter.
3. The asset is explicitly allowlisted and the amount is capped.
4. Callback caller and initiator are authenticated.
5. Callback asset and amount must exactly match the active request.
6. Only one callback is accepted during an active request.
7. Premium must be within the owner-configured per-asset absolute cap.
8. The strategy hook must leave at least principal plus premium.
9. Approval is reset and then set to exactly principal plus premium.
10. The provider call must return after repayment; the receiver balance cannot
    be lower than its pre-loan balance and the exact allowance must be consumed.
11. Any revert unwinds the transaction atomically.

## Mandatory work before deployment

- Implement a provider-specific adapter against verified deployed ABI and bytecode.
- Add provider-specific premium caps and fee verification.
- Implement the strategy hook with fixed router, selector, token, route, deadline,
  and slippage allowlists. Never accept arbitrary target addresses or unrestricted calldata.
- Add tests for callback spoofing, wrong asset/amount, reentrancy, malicious tokens,
  fee-on-transfer behavior, approvals, pause, and repayment.
- Add Foundry fuzz, invariant, and fork tests against each actual provider. A first local mock-provider suite and Foundry CI job are now present; execution evidence is pending.
- Pin Solidity compiler, optimizer, EVM target, dependency versions, and reproducible builds.
- Obtain independent contract security review before deployment.

## Important limitation

The normalized adapter interface is internal; real providers do not necessarily expose
this ABI. Each provider needs a wrapper that validates its native callback semantics.
The base is abstract and deliberately does not implement swaps. G5 cannot pass until
adapters, tests, fork evidence, and review are complete.
