# Provider selection in Flashloan Control Center

Updated: 2026-12-22.

## User-facing behavior

The private Control Center now has a **Nhà cung cấp vay** workspace for the supported protocol catalog:

- Aave V3
- Balancer V2
- Balancer V3
- Morpho Blue
- SparkLend
- Uniswap V2 Flash Swap
- Maker DssFlash
- ERC-3156 (individual lender registrations are still required)

The operator can select a chain context, choose automatic ranking or manual selection, enable/disable candidates, and save the preference. The server validates protocol IDs and persists the selection inside the existing encrypted configuration file. No RPC endpoint or private key is sent to the browser as part of this setting.

## Selection semantics

- **Automatic ranking** means the selected candidates may be considered by the optimizer once the corresponding on-chain adapter, deployment and quote readers are qualified.
- **Manual selection** limits the candidate list to the selected protocol IDs.
- The selection is a preference, not an instruction to bypass validation. Every candidate still needs an exact chain deployment, bytecode/proxy verification, asset support, live fee quote, same-block capacity, callback validation, simulation and risk approval.
- A zero-fee label does not mean unlimited liquidity or a guaranteed best route.
- Uniswap V2 is an AMM flash swap with invariant-based repayment, not a generic lender.
- ERC-3156 is an interface standard; each lender address must be independently configured and verified.

## Current implementation boundary

The Control Center stores the selection preference, but the scanner/control-plane bridge that consumes this preference is not yet complete. The platform capability resolver now supports returning multiple explicitly selected eligible provider configurations, rather than rejecting the request as ambiguous. It still requires explicit per-chain provider configuration.

Adapter coverage is incomplete. Aave V3 and Morpho Blue adapter code exists; Morpho Solidity CI is not yet green. Balancer V2/V3, SparkLend, Uniswap V2, Maker DssFlash and concrete ERC-3156 lender adapters/readers remain to be implemented and tested. No provider is live-qualified solely because it appears in the UI.

Execution remains disabled. No provider is enabled for real-money transactions by this change.
