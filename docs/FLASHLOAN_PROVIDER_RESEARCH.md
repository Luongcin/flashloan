# Flash-loan provider research and eligibility matrix

Research baseline: 2026-12-22. This is a source-backed integration inventory, not a claim that every provider is deployed, liquid, or production-qualified on every configured chain. Governance parameters and deployments change; the scanner must read the exact chain's contracts at the pinned block before every quote.

## Scope: individual access

"Available to an individual" here means a permissionless public on-chain contract interface that an individual developer/operator can call through their own smart contract, without being an approved institutional borrower. It does **not** mean consumer cash loans, personal credit, or a guarantee that a wallet can borrow any amount. Flash loans require a contract receiver/callback and atomic repayment; they are not funds paid to a personal bank account.

## Candidate providers

| Protocol | Mechanism | Fee rule documented | Constraints and qualification |
|---|---|---|---|
| Aave V3 | `flashLoanSimple` (one asset) or `flashLoan` (multi-asset) | Docs state 0.05% initial premium; governance can change it. Read `FLASHLOAN_PREMIUM_TOTAL` and `FLASHLOAN_PREMIUM_TO_PROTOCOL` live. | Reserve must exist, be active, not paused, flash-loan enabled and sufficiently liquid. Simple fee is not waived. Multi-asset path may waive fee for ACL-approved flash borrowers; individuals must not assume approval. Callback `executeOperation`; repay principal + premium in same tx. |
| Balancer V2 | Vault flash loan | Current Balancer docs say V2 flash-loan fee was set to zero; historic governance could change the fee. Read the Vault's current fee configuration on each chain. | Requires Vault token balance and `receiveFlashLoan` callback; repay each token plus fee in same tx. Zero fee does not guarantee liquidity. |
| Balancer V3 | Vault unlock / sendTo / settle flash-loan flow | Docs describe fee-free by design. | Different callback/settlement architecture from V2; do not reuse V2 adapter. Verify deployed Vault, token balance, unlock callback and settle accounting per chain. |
| Morpho Blue | `flashLoan(token, assets, data)` | Morpho contract docs state `flashFee` is zero for ERC-3156 compatibility; the Morpho flashLoan path itself has no fee. | Available liquidity is the Morpho contract's token balance across markets, collateral balances and donations, not a promise of unlimited capacity. Callback `onMorphoFlashLoan`; caller approves Morpho for repayment. Not ERC-3156 compliant as-is. |
| SparkLend | Aave-derived `flashLoan` / `flashLoanSimple` | Governance-controlled premium; read `FLASHLOAN_PREMIUM_TOTAL` and reserve flags live. Fee waiver for `FLASH_BORROWER_ROLE` applies to multi-asset flashLoan; Simple does not waive. | Spark docs currently list Ethereum support; Gnosis deployment is deprecated. Reserve must have `flashLoanEnabled`; Spark disables flash-loan-into-borrow. Callback and Pool semantics need a Spark-specific adapter/config even where interfaces resemble Aave. |
| Uniswap V2 Flash Swaps | Pair `swap(..., data)` callback | Not a separate loan-premium schedule: the normal 0.30% swap fee is embedded in repayment math. Same-token repayment has effective cost about 0.3009027% of withdrawn amount; cross-token repayment follows the pair's invariant/input formula. | Pair-specific, only assets in that pair, liquidity bounded by reserves. Callback `uniswapV2Call`. It is an AMM flash swap, not a generic lender; pair and factory must be verified. |
| MakerDAO DssFlash | DAI flash mint implementing ERC-3156 | The official current `DssFlash` source returns zero from `flashFee`; query the deployed lender live rather than assuming this remains unchanged. | DAI-only; `maxFlashLoan(DAI)` returns the governance-configured `max` while unlocked. Verify module code, `vat.live()`, ceiling and DAI deployment. Not a reserve-backed pool loan. |
| ERC-3156 lenders | Standard `flashLoan`, `flashFee`, `maxFlashLoan` interface | Lender-specific; query `flashFee(token, amount)` and `maxFlashLoan(token)` at the pinned block. | ERC-3156 is an interface standard, not a lender or deployment registry. Each lender address must be independently identified, audited/verified, and tested. Callback `onFlashLoan` must return the required magic value. |

## Primary documentation reviewed

- Aave V3 flash-loan guide: https://aave.com/docs/aave-v3/guides/flash-loans
- Aave V3 Pool reference: https://aave.com/docs/aave-v3/smart-contracts/pool
- Balancer V2/V3 flash-loan fee policy: https://docs.balancer.fi/concepts/governance/protocol-fees.html
- Balancer V3 flash-loan flow: https://docs.balancer.fi/concepts/vault/flash-loans.html
- Morpho flash loans: https://docs.morpho.org/learn/concepts/flashloans/
- Morpho Blue contract reference: https://docs.morpho.org/developers/contracts/blue/
- SparkLend product and supported networks: https://docs.spark.finance/products/sparklend
- SparkLend Pool reference: https://docs.spark.finance/dev/sparklend/core-contracts/pool
- Uniswap V2 flash swaps: https://developers.uniswap.org/docs/protocols/v2/concepts/flash-swap
- Uniswap V2 repayment formula: https://developers.uniswap.org/docs/protocols/v2/guides/flash-swaps
- Maker Flash Mint Module (MIP-25): https://github.com/sky-ecosystem/dss-flash/blob/master/src/flash.sol
- ERC-3156 standard: https://ercs.ethereum.org/ERCS/erc-3156

## Fee interpretation: do not compare unlike mechanisms

1. Aave/Spark premiums and Balancer V2 fee are protocol parameters and must be read from the actual deployment.
2. Morpho and Balancer V3 are documented as zero-fee, but the usable amount is still capped by the contract's available token balance and same-transaction settlement rules.
3. Uniswap V2 fee is swap invariant math, not a lender premium. The exact repayment amount depends on whether repayment is in the same token or the pair's other token.
4. Maker DssFlash is DAI-only and implements ERC-3156. The currently reviewed official source reports zero fee and exposes a governance-controlled maximum; the scanner must still query `flashFee` and `maxFlashLoan` from the exact deployed contract.
5. ERC-3156 `flashFee` is queried per lender, token and amount. Never assume all compliant lenders charge the same fee.

## Eligibility and production gates

- Permissionless interface is not equal to unrestricted liquidity. Aave/Spark reserve flags, Balancer Vault balances, Morpho token balances, Uniswap pair reserves and Maker debt ceiling all constrain capacity.
- A protocol appearing in this list does not establish that its deployment exists on all seven project chains.
- Each chain/provider/asset tuple needs a verified contract address, bytecode/proxy implementation, token decimals, fee source, callback semantics, live liquidity and pinned-block evidence.
- The scanner must query fee and capacity for the exact requested asset and amount, then simulate the actual callback path. It must compare total net outcomes, including DEX fees, gas, slippage, bridge/currency conversion where relevant, and failed execution cost.
- Do not route production execution through an unverified `operator_defined` lender.
- No consumer loan, collateralized long-duration borrow, credit line, or centralized lender is included as a flashloan source. Those products cannot be atomically borrowed and repaid by the current contract flow and would introduce real debt obligations.

## Implementation status in this repository

The repository now contains protocol-specific adapter code for Aave V3, Balancer V2, Balancer V3, Morpho Blue, SparkLend, Uniswap V2 same-token flash swaps, and generic ERC-3156 lenders. Maker DssFlash is supported through the ERC-3156 adapter only when the exact deployed module conforms to that interface. Mock integration tests for the five additional adapters passed CI at commit `6bd6278`; the later ERC-3156 callback-fee quote hardening is in a subsequent commit and requires its own CI confirmation.

The website's saved provider allow-list is now exposed through a token-protected internal endpoint. The scanner includes a runtime loader and filtering helper that must be called by the future scan orchestration to apply the selection to explicitly configured provider deployments. This does not discover or authorize deployment addresses, and the opportunity-scanning loop is not yet complete. Provider-specific live readers, per-chain verified deployments, fork tests, and security review remain required. Fee values in config are reference values only; the optimizer uses pinned live quotes, including exact token fee amounts for AMM and ERC-3156 mechanisms. Do not enable real execution until every gate passes.


## Implementation progress — Morpho Blue adapter (2026-12-22)

A protocol-specific Solidity adapter has been added at
`contracts/src/adapters/MorphoBlueFlashloanAdapter.sol`.

- Calls Morpho Blue `flashLoan(token, assets, data)`.
- Implements `onMorphoFlashLoan(uint256,bytes)` and validates the configured Morpho caller,
  active request, asset amount, receiver and one-callback-only invariant.
- Normalizes the callback to the repository receiver callback with a zero premium.
- Pulls the principal back from the receiver and grants Morpho an exact, temporary allowance.
- Rejects a skipped callback, duplicate callback, unsolicited callback, reentrancy and incomplete repayment.
- The Morpho contract's own token balance is the upper bound for the available amount; a read-only
  liquidity check and a live fork test against an explicitly verified deployment remain outstanding.

The adapter has mock-based Foundry tests in
`contracts/test/FlashloanReceiverBase.t.sol`. These are not a substitute for a fork test,
security review or audit. No Morpho deployment address is enabled by this change.
