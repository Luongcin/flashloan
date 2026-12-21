# Flashloan

An independent, multi-chain EVM flashloan research and execution system. It is designed to discover opportunities from verifiable live on-chain data, calculate net profitability, simulate transactions, execute only with explicit authorization, and verify outcomes from on-chain receipts.

> **Safety status:** Read-only/research by default. Mainnet capital execution is disabled by default. Never commit private keys or production secrets.

## Project status

The architecture baseline is documented. Engineering foundation is the current delivery phase; live-data discovery, contracts, and execution are not yet completed capabilities.

## Architecture and delivery documents

- [Master blueprint](docs/MASTER_BLUEPRINT.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Roadmap](docs/ROADMAP.md)
- [Module specifications](docs/MODULE_SPECIFICATIONS.md)
- [Data flow](docs/DATA_FLOW.md)
- [Security policy](docs/SECURITY_POLICY.md)
- [Testing strategy](docs/TESTING_STRATEGY.md)
- [Change control](docs/CHANGE_CONTROL.md)
- [Acceptance criteria](docs/ACCEPTANCE_CRITERIA.md)

## Initial network scope

Ethereum, Arbitrum, Base, BNB Chain, Polygon, Optimism, and Avalanche. Each chain has an independent execution context. Cross-chain routes are not treated as atomic flashloan transactions.

## Planned capabilities

- Cross-DEX, triangular, and multi-hop arbitrage research.
- Verified liquidation opportunity discovery.
- Provider and route optimization.
- Net-profit calculation after loan premium, DEX fees, gas, slippage, and execution costs.
- State-aware simulation, explicit authorization, and receipt-based reconciliation.

## Development principles

- Live data must include provenance, block/time, and freshness.
- Fixtures are test-only and must never be silently presented as live data.
- Financial arithmetic uses integer base units.
- Every stage records evidence and rejection reasons.
- No live transaction without authorization, limits, and successful preflight.

## Setup

The implementation toolchain and exact dependency versions will be pinned in the G1 foundation phase. Until then, this repository is the approved architecture and security baseline, not a deployable trading bot.

Copy `.env.example` to a local `.env` only when implementation requires it. Keep signing credentials separate and disabled by default.

## License

License selection is pending owner decision.
