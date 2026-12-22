# Aave V3 read-only reserve inspection

The manual GitHub Actions workflow performs two read-only stages at the same pinned Ethereum block:

1. Verify chain ID, configured PoolAddressesProvider code, dynamic `getPool()` pointer and Pool code.
2. Read `getReservesList()`, `FLASHLOAN_PREMIUM_TOTAL()`, each reserve's `getConfiguration(asset)`, and each underlying token's `balanceOf(Pool)`.

The reserve list is bounded to 128 entries and validates ABI offsets, lengths, canonical non-zero addresses, and duplicates. The premium is returned as basis points. Every balance is a raw integer in the token's smallest unit; decimals and USD value are not inferred.

## Reserve configuration screening

The inspector decodes the Aave reserve configuration bitmap using the documented bit layout:
- bit 56: active
- bit 57: frozen (reported separately)
- bit 60: paused
- bit 63: flashloan enabled

The `preflight_candidate` label requires active, not paused, flashloan enabled, and a positive underlying Pool balance. Frozen is reported independently and is not silently treated as a flashloan-disable flag. Assets failing one of the required checks are labelled `not_eligible`.

The selector used for `getConfiguration(address)` is `0xc44b11f7`, cross-checked against the generated Aave V3 Pool binding. The return value is decoded as the single 32-byte configuration bitmap.

## Critical limitations

`preflight_candidate` is only a preliminary screening result, not proof that a requested amount can be borrowed or that a flashloan will succeed. Pool token balance is only a liquidity indicator. Token transfer restrictions, requested-amount constraints, implementation-specific validation, and execution-time state changes can still cause failure. This probe does not execute a forked transaction and does not authorize execution.

No live RPC run is claimed until an operator supplies the repository secret and runs the workflow. No transaction is signed or submitted.


## Local Ethereum fork integration test

A separate manual workflow, `.github/workflows/aave-v3-fork-test.yml`, runs the adapter against the real Ethereum Aave V3 Pool on a **local Foundry fork**:

1. Resolve the live Pool through the configured PoolAddressesProvider.
2. Check the reserve's active, paused and flashloan-enabled flags.
3. Deploy the adapter and receiver inside the local fork.
4. Invoke the real `flashLoanSimple` path against the forked Pool.
5. Verify callback completion, repayment, Pool balance delta, and cleared allowances.

Run it from GitHub on a phone: **Actions → Aave V3 Ethereum Fork Integration Test → Run workflow**. Keep `ETHEREUM_RPC_URL` as a repository Actions secret; never paste it into chat. Inputs are the provider, reserve asset and amount in raw token base units.

### What this test proves—and does not prove

The workflow does not broadcast or sign any mainnet transaction. It mutates only the local fork. The test-only receiver injects a premium-sized token balance with Foundry's `deal` cheatcode to stand in for strategy proceeds; this is deliberately **not** a DEX arbitrage simulation and does not prove profitability. It validates the deployed Aave Pool callback/repayment integration and allowance cleanup under the fork's current state.

The ordinary CI suite has no RPC dependency. When `ETHEREUM_RPC_URL` is absent, the fork test exits without exercising a live fork; only the manual fork workflow constitutes an actual integration run. A successful workflow run must be inspected before claiming fork validation.
