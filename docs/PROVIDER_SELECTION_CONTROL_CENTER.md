# Provider selection in Flashloan Control Center

Updated: 2026-12-22.

## Unified eight-source catalog

The Control Center presents these eight protocol families as selectable candidates:

| Source | On-chain mechanism | Adapter code | Live quote / liquidity rule | Production status |
|---|---|---|---|---|
| Aave V3 | Pool `flashLoanSimple` / `executeOperation` | Aave-specific adapter exists | Read Pool premium, reserve flags and underlying balance at one pinned block | Not production-qualified; fork test / deployment verification required |
| Balancer V2 | Vault `flashLoan` / `receiveFlashLoan` | Balancer V2-specific single-asset adapter added | Fee comes from callback; capacity from Vault token balance | New adapter; mock/fork tests and verified Vault per chain required |
| Balancer V3 | Vault `unlock` / `unlockCallback` / `sendTo` / `settle` | Balancer V3-specific adapter added | Fee-free documented flow; transient accounting and Vault balance | New adapter; fork tests and verified Vault per chain required |
| Morpho Blue | `flashLoan` / `onMorphoFlashLoan` | Morpho-specific adapter exists | Zero fee; Morpho token balance bounds liquidity | Mock tests exist; live fork test and verified deployment required |
| SparkLend | Pool `flashLoanSimple` / `executeOperation` | Spark-specific adapter added | Read Spark Pool premium, reserve flash-loan flag and liquidity | New adapter; fork tests and verified Pool per chain required |
| Uniswap V2 Flash Swap | Pair `swap` / `uniswapV2Call` | Pair-specific same-token repayment adapter added | Exact 997/1000 invariant repayment; pair reserves | New adapter; only same-token repayment path implemented; pair/factory verification and fork tests required |
| Maker DssFlash | DAI-only flash mint implementing ERC-3156 | Uses generic ERC-3156 adapter | Read `flashFee(DAI, amount)` and `maxFlashLoan(DAI)`; reviewed official source currently reports zero fee and a governance-set maximum | Not qualified; verify exact DssFlash deployment, DAI address, module live state and capacity |
| ERC-3156 lenders | Lender `flashLoan` / borrower `onFlashLoan` | Generic ERC-3156 adapter added | Query `flashFee(token, amount)` and `maxFlashLoan(token)` | Each concrete lender must be separately registered, verified and fork-tested |

## Website behavior

The private Control Center offers automatic ranking or manual protocol selection, chain context, a selected-source count and encrypted server-side persistence. The server validates the submitted protocol IDs and stores the operator preference in the encrypted configuration file.

Automatic ranking is not permission to call every listed contract. Manual selection is not a way to bypass provider checks. A candidate is usable only when its exact chain deployment, token, live liquidity, fee quote, callback and simulation have all passed validation.

## Optimizer fee semantics

The optimizer accepts a live exact `feeAmount` quote for non-bps fee models. This is mandatory for Uniswap V2 AMM repayment and ERC-3156 lender quotes. Legacy bps-based providers retain strict agreement checks between their configured reference and observed quote. The optimizer pins observations to one block and rejects stale, missing, ambiguous or mismatched data.

For Uniswap V2 the adapter currently supports same-token repayment only; it calculates the minimum repayment using the canonical 997/1000 invariant. Cross-token repayment is intentionally not enabled.

## Important integration gap

The provider preference is persisted by the Control Center. A token-protected read-only endpoint exposes only the selected mode and protocol IDs. The scanner now has a runtime loader and `getSelectedProviderCandidates(...)` helper to validate and apply this allow-list to explicitly configured provider deployments before capability resolution. The eventual scan orchestration must call this helper; the current scanner remains a read-only probe foundation rather than a completed opportunity-scanning loop. Configure the same `SCANNER_CONTROL_TOKEN` (at least 32 characters) in the Control Center and scanner, plus `FLASHLOAN_CONTROL_PLANE_URL` in the scanner. Use HTTPS outside loopback. This bridge does not expose RPC URLs or encryption keys. Provider-specific on-chain quote/readers and deployment registries are still required before each source can be considered live-eligible.

## Safety and release gates

- Adapter source code is not an audit.
- Mock-based integration tests have passed for the new adapters at the cited commit; protocol fork tests, bytecode/proxy verification, deployment-specific quote checks and security review are still outstanding.
- No verified deployment address or asset allowlist is inferred from a protocol name.
- No provider is production-ready merely because it is visible or selectable in the website.
- Real transaction submission and signing remain disabled.
- Do not deploy the Control Center or merge the pull request until the complete system and its tests are reviewed.
