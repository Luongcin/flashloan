# Multi-Network Platform Capability Layer

## Purpose

The platform capability registry is the central compatibility gate for multi-network, multi-asset and multi-strategy operation. It resolves a complete tuple:

`chain + asset + strategy + provider (when required) + DEX deployments + requested mode`

No component may infer contract addresses, token addresses, fees, provider support, or execution eligibility from a chain name or token symbol.

## Supported network baseline

The chain registry currently knows these EVM networks: Ethereum (1), Arbitrum One (42161), Base (8453), BNB Chain (56), Polygon PoS (137), Optimism (10), and Avalanche C-Chain (43114). Knowledge of a chain is not activation. Every chain remains disabled until an operator supplies and verifies its RPC and deployment configuration.

The current scanner and quote adapter support operator-registered V2-compatible constant-product pools. The existence of a chain entry does not imply that every DEX, flashloan provider, token, or strategy is supported there.

## Configuration model

- **AssetConfig:** chain-specific token contract address, symbol, decimals, metadata source and enabled flag. The same symbol/address on another chain is a different asset record.
- **DexDeployment:** chain-specific router/factory, protocol family, explicit fee and fee source, adapter ID and enabled flag. No default fee is allowed.
- **FlashloanProviderConfig:** existing provider registry record, chain, provider address, supported asset allowlist, fee source, interface version and enabled flag.
- **StrategyConfig:** strategy ID, supported DEX protocol families, flashloan requirement, hop limit, mode and enabled flag.
- **PlatformConfig:** the explicit operator allowlist joining the above records.

## Multi-chain runtime coordinator

`services/scanner/src/multi-chain-coordinator.ts` probes every configured network with bounded concurrency and per-chain failure isolation. It verifies:
- RPC `eth_chainId` equals the expected registry chain ID;
- a non-negative block height is returned;
- the exact block header can be fetched at that height;
- the returned block number and 32-byte block hash are well formed.

The coordinator returns per-chain health and pinned block identity without exposing RPC URLs. One failed endpoint does not prevent other networks from being checked. This is a health/provenance probe, not proof of pool liquidity or profitable opportunities.

## Strategy families

| Strategy | First platform support | Required qualification |
|---|---|---|
| Cross-DEX | Same-chain V2-compatible pool route discovery | Multiple independently verified DEX deployments and fee sources |
| Triangular | Same-chain 3-leg cycle discovery | Route continuity, token/pool uniqueness, all fee models |
| Multi-hop | Bounded same-chain route discovery | Configured hop/liquidity limits and gas-aware optimization |
| Liquidation | Disabled/research-only until adapter exists | Lending protocol, health-factor and liquidation incentive model |
| MEV-aware | Not execution-qualified | Ordering, inclusion, sandwich/reorg and revert-risk model |
| Cross-chain research | Research-only | Bridge, finality, settlement, inventory and counterparty model; not atomic |

## Fail-closed behavior

The resolver rejects unknown/disabled chains, unregistered/disabled assets, ambiguous strategy/provider/DEX entries, invalid addresses, missing metadata or fee sources, unsupported adapters, incompatible DEX/strategy combinations, disabled providers, unsupported flashloan assets, and unqualified execution modes.

Cross-chain research cannot request simulation or execution through this capability gate. A chain registry entry or an enabled strategy record is not a substitute for live contract verification, fork tests, risk approval, authorization or receipt reconciliation.

## Current implementation boundary

This layer is configuration and compatibility infrastructure. It does not itself:
- discover token or pool addresses;
- verify a token's on-chain identity;
- prove that a DEX or lending pool has liquidity;
- fetch market prices or calculate profitability;
- implement V3 concentrated-liquidity math;
- submit transactions or manage signing keys.

Those responsibilities remain in their dedicated adapters and lifecycle gates. Only implemented and tested adapters may be enabled.
