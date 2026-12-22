# Aave V3 read-only reserve inspection

The manual GitHub Actions workflow now performs two read-only stages at the same pinned Ethereum block:

1. Verify chain ID, configured PoolAddressesProvider code, dynamic `getPool()` pointer and Pool code.
2. Read `getReservesList()`, `FLASHLOAN_PREMIUM_TOTAL()`, and each underlying token's `balanceOf(Pool)`.

The reserve list is bounded to 128 entries and validates ABI offsets, lengths, canonical non-zero addresses, and duplicates. The premium is returned as basis points. Every balance is a raw integer in the token's smallest unit; decimals and USD value are not inferred.

## Critical limitation

The current probe does **not** read each reserve's configuration bitmap, so `flashloanEnabled` is explicitly reported as `not_checked`. A positive Pool token balance is not proof that the asset can be borrowed or that the entire balance is available for a flashloan. The result must not be used as an execution authorization or profitability signal.

The next gate is to add a verified configuration getter selector and decode bit 63 from Aave's reserve configuration, then add a local fork test and compare results against independent official Aave data. No live RPC run is claimed until an operator supplies the repository secret and runs the workflow.
