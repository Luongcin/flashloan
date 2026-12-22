# Provider deployment registry and live-read status

Reviewed: 2026-12-22. Registry records below are addresses published by the official protocol sources linked on each record. They are not yet independently bytecode-verified by this repository's RPC probes. All records have `executionEligible: false`.

## Coverage

| Provider | Ethereum | Arbitrum | Base | BNB | Polygon | Optimism | Avalanche |
|---|---:|---:|---:|---:|---:|---:|---:|
| Aave V3 PoolAddressesProvider | Listed | Listed | Listed | Listed | Listed | Listed | Listed |
| Balancer V2 Vault | Listed | Listed | Listed | Listed | Listed | Listed | Listed |
| Balancer V3 Vault | Listed | Listed | Listed | — | — | Listed | Listed |
| Morpho Blue | Listed | Listed | Listed | Listed | Listed | Listed | Listed |
| SparkLend PoolAddressesProvider | Listed | — | — | — | — | — | — |
| Uniswap V2 Factory | Listed | Listed | Listed | Listed | Listed | Listed | Listed |
| Maker DssFlash | Listed | — | — | — | — | — | — |
| ERC-3156 generic | Lender-specific | Lender-specific | Lender-specific | Lender-specific | Lender-specific | Lender-specific | Lender-specific |

"Listed" means the official source publishes a deployment address. It does not assert that a particular asset is supported, enabled for flash borrowing, liquid, or safe to use. Balancer V3 on BNB and Polygon is deliberately absent because the active deployment files checked did not list a V3 Vault there. SparkLend is currently supported on Ethereum; the former Gnosis deployment is deprecated.

## Runtime verification

- `verifyProviderDeploymentCode(...)` checks the configured RPC chain ID and reads bytecode at the published address at a pinned block.
- Result `code_present` means only that non-empty code exists at that address. It does not verify source equivalence, proxy implementation, ABI behavior, or protocol identity.
- `readCustodyLiquidity(...)` reads ERC-20 `balanceOf(provider)` at a pinned block for Morpho Blue and Balancer V2/V3. It deliberately does not apply this shortcut to Aave or Spark because their reserve liquidity is represented through reserve/aToken accounting.
- `readLiveProviderQuote(...)` resolves Aave/Spark's current Pool from the address provider, reads live flash-loan premium and reserve configuration, resolves the aToken, then reads underlying liquidity at the same pinned block. It reads Balancer V2's live `getFlashLoanFeePercentage()` and Morpho/Balancer V3 custody balances.
- `quoteErc3156Lender(...)` reads a concrete lender's `maxFlashLoan` and `flashFee`; it cannot run until an exact lender address is registered/provided.
- `resolveUniswapV2Pair(...)` resolves a pair from the official factory and checks pair bytecode. `readUniswapV2PairSnapshot(...)` then reads token ordering, stored reserves and actual ERC-20 balances at the same pinned block, and exposes the canonical same-token repayment calculation. Fork simulation and transaction-specific reserve checks remain separate gates.
- Every result remains `executionEligible: false`.

## Important adapter/deployment distinctions

- Aave and Spark registry entries are PoolAddressesProvider addresses. Resolve the current Pool from the provider on-chain; do not hardcode the Pool proxy from a stale snapshot.
- Uniswap V2 registry entries are factories, not flash-loan pools. A token pair must be resolved from the factory and each pair must be checked for code, token ordering, reserves, and exact repayment constraints before an adapter can use it.
- Balancer V2/V3 entries are Vault addresses; their callbacks and accounting are different and remain separate adapters.
- Morpho Blue entries are core protocol addresses; the token balance at the Morpho contract is the first liquidity bound, not a market-specific guarantee.
- ERC-3156 is an interface standard, not a lender. Add one record per independently verified lender.
- Maker DssFlash is registered only on Ethereum using the current `MCD_FLASH` address from the Sky spells address registry. Its live reader checks the DAI token, `Vat.live()`, `maxFlashLoan` and `flashFee` at one block. The legacy MCD_FLASH address is not selected.

## Primary upstream sources

- Aave Address Book: https://github.com/aave-dao/aave-address-book
- Aave PoolAddressesProvider behavior: https://aave.com/docs/aave-v3/smart-contracts/pool-addresses-provider
- Balancer V2/V3 deployments: https://github.com/balancer/balancer-deployments
- Morpho Blue addresses: https://docs.morpho.org/developers/contracts/addresses/
- SparkLend address registry: https://github.com/sparkdotfi/spark-address-registry/blob/master/src/SparkLend.sol
- SparkLend supported networks: https://docs.spark.finance/products/sparklend
- Maker/Sky mainnet deployment registry: https://github.com/sky-ecosystem/spells-mainnet/blob/master/src/test/addresses_mainnet.sol
- Maker DssFlash ERC-3156 source: https://github.com/sky-ecosystem/dss-flash/blob/master/src/flash.sol
- Uniswap V2 factories: https://developers.uniswap.org/docs/protocols/v2/deployments

## Provider-aware pricing and risk gate

- `LiveProviderQuote` now carries both the pinned block number and block hash. Provider pricing rejects a quote unless chain, start asset, amount, block number and block hash match the candidate cycle.
- `priceCycleWithProvider(...)` passes the exact provider-returned `feeAmount` into the integer-only profit engine. It does not infer a universal flash-loan fee in basis points.
- `assessProviderArbitrageRisk(...)` adds a mandatory provider provenance record to the existing market provenance gate. It checks live mode, source, chain, block number/hash, provider capacity, exact fee equality, reserve state, and execution lock.
- A candidate is approved only when the existing profit/freshness/risk policy and all provider-specific checks pass. This is a research/risk decision only; it does not authorize or submit a transaction.
- Tests cover exact fee propagation, capacity and reserve rejection, exact block-hash matching, provider provenance mismatch, fixture data rejection and fee mismatch.

## Next qualification gates

1. Run `verifyProviderDeploymentCode` against RPC endpoints for every listed record and save block-pinned results.
2. Resolve Aave/Spark Pool proxies and reserve data at the same block; check active/paused/flashLoanEnabled flags and live premiums.
3. Read Balancer V2 fee configuration and Vault custody balances; verify V3 unlock/settle behavior and custody balances.
4. Check Morpho bytecode and live token balances; validate token decimals and transfer behavior.
5. Resolve Uniswap V2 pairs from factories for each configured token pair; read reserves and actual token balances.
6. Maker DssFlash is registered on Ethereum; confirm its code, DAI token and Vat live state with the live reader. Add other ERC-3156 lenders one at a time.
7. Fork-test each chain/protocol pair. A successful mock CI run is not a live protocol qualification.

No mainnet transaction is submitted by these scanner modules. Execution remains disabled.

## Running the read-only quote scan

1. Configure a read-only RPC URL for the selected chain (for example `ETHEREUM_RPC_URL`).
2. Configure the same random `SCANNER_CONTROL_TOKEN` (at least 32 characters) in the Control Center and scanner environment.
3. Start the Control Center with `npm run control-panel`; the scanner uses `FLASHLOAN_CONTROL_PLANE_URL` to read the saved website selection.
4. Run `npm run scan:providers -- 1 <TOKEN_ADDRESS> <AMOUNT_IN_BASE_UNITS>`.

The CLI prints block-pinned provider quotes and read failures. The amount must be in the token's smallest unit. It never submits a transaction. Do not paste RPC URLs containing credentials into logs or source control. A scan is not a profitability verdict: DEX route prices, gas, slippage, transfer restrictions, reorg handling and atomic fork simulation must still be evaluated.


## Provider opportunity optimizer

The provider opportunity optimizer ranks only candidates that have already passed the provider-aware risk gate. Comparisons are isolated by exact chain, start asset, input amount, route, block number, and block hash; candidates from different market snapshots or different routes are never presented as direct alternatives.

Within each comparable group, the order is highest net profit first, then lower exact flashloan fee, lower gas cost, and stable candidate ID. Candidates with failed risk, mismatched provider identity, asset, amount, fee, capacity, or block evidence are rejected with reason codes. Non-positive net profit is excluded.

This stage is a deterministic research ranking only. It does not discover live market routes by itself, authorize a transaction, run a fork simulation, or enable execution. A provider candidate must still be produced by the live scanner, priced against a same-block market cycle, assessed by the risk gate, and separately simulated. Execution remains disabled.
