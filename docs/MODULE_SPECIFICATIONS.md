# Module Specifications

All modules expose typed inputs/outputs, structured errors, health metrics, and tests. Interfaces are versioned; shared financial logic has one implementation.

| ID | Module | Inputs | Outputs | Key failure states |
|---|---|---|---|---|
| M01 | Chain & Capability Registry | Chain, asset, DEX, provider and strategy configuration | Explicitly allowed compatible capability tuples | Unknown/disabled chain, asset or strategy; ambiguous provider/DEX; unsupported adapter |
| M02 | Data Collector | Chain, block policy, query | Raw on-chain observations | RPC timeout, rate limit |
| M03 | Data Validator | Raw observations | Validated normalized data | Stale, malformed, inconsistent |
| M04 | Market Engine | Validated pools/tokens/gas | Market snapshots | Missing liquidity/state |
| M05 | Opportunity Engine | Market snapshots, strategy config | Candidate opportunities | No route, unsupported protocol |
| M06 | Route Engine | Candidate, pool graph | Executable route description | Invalid path, insufficient liquidity |
| M07 | Profit Engine | Same-chain cycle, amount, explicit per-pool fee and cost inputs | Integer constant-product hop quotes and conservative net P&L | Missing fee, invalid route, inconsistent block, invalid cost input |
| M08 | Risk Engine | Profit quote, live provenance, policy limits | Fail-closed approval/rejection with reason codes | Stale/mismatched data, policy invalid, limit exceeded |
| M09 | Simulation Engine | Tx plan, block reference | Simulation evidence | Revert, state drift, unavailable fork |
| M10 | Execution Engine | Approved simulation, authorization | Submission and receipt references | Unauthorized, nonce, RPC failure |
| M11 | Contract Layer | Loan parameters, route | Atomic execution and repayment | Callback/auth/repayment failure |
| M12 | Verification Engine | Receipt, events, pre-state | Verified realized outcome | Missing receipt, accounting mismatch |
| M13 | Storage & API | Domain records and queries | Durable records/API responses | Persistence or schema failure |
| M14 | Monitoring & Control | Health, metrics, policies | Alerts and controlled state changes | Stale monitor, invalid config |

## Required module contract

Each module must document:
1. Public TypeScript/Solidity interfaces and schema version.
2. Input validation and units.
3. Output guarantees and provenance.
4. Error codes and retryability.
5. Configuration and secret references.
6. Metrics, structured logs, and trace correlation.
7. Unit, integration, and failure-path tests.
8. Ownership and dependency graph.

## Boundary rules

- M01 is the only authority for resolving an enabled chain/asset/provider/DEX/strategy compatibility tuple. Registry presence is not live qualification.
- M07 is the sole canonical source for profit arithmetic.
- M08 consumes M07 outputs and applies policy; it does not recalculate P/L.
- M03 owns validation/freshness decisions; downstream modules may reject but may not relabel stale data as fresh.
- M10 is the only off-chain transaction submission boundary.
- M11 enforces on-chain authorization, callback validation, and repayment.
- M12 is the only authority for marking an execution as realized/verified.

## Multi-network and multi-strategy capability layer

The typed capability registry is implemented in `packages/platform/src/capability-registry.ts`. It resolves an explicit tuple of chain, chain-specific asset address, strategy, provider (when required), DEX deployments, and requested mode. It also validates duplicate and malformed configuration records.

- The initial chain registry lists Ethereum, Arbitrum, Base, BNB Chain, Polygon, Optimism and Avalanche. Each remains disabled until operator configuration and live verification.
- Assets are identified by chain ID plus contract address, not symbol alone. Metadata source and decimals are explicit.
- DEX deployments require chain-specific router, protocol family, explicit fee source, supported adapter and enabled flag.
- Provider compatibility is checked against chain and supported asset.
- Strategy configuration declares supported DEX families, flashloan requirement, hop bounds, enabled state and mode.
- Cross-chain research is research-only because ordinary flashloans are atomic within one chain; bridge and settlement paths cannot be treated as atomic flashloan routes.
- The current adapter allowlist is constant-product V2 only. V3, stable-swap, concentrated liquidity, non-EVM chains, liquidation execution and MEV execution are not implied by registry entries.

This layer is a configuration and compatibility gate. It does not discover addresses, verify on-chain liquidity, fetch prices, calculate profitability, simulate transactions or submit transactions.

## Profit Engine v1 scope and limitations

- The initial quote model supports constant-product V2-compatible pools only.
- Each pool fee must be supplied explicitly from a verified protocol configuration; there is no default fee.
- The AMM output calculation uses integer base units and retains the fee fraction through the division to avoid intermediate rounding.
- Flashloan premium, gas cost, slippage allowance, and other costs are denominated in the starting token's base units. Gas conversion must be supplied by a separately verified pricing component.
- DEX fees are already reflected in each hop's amountOut and are not subtracted a second time in net P/L.
- A positive quote is a model estimate, not an executable or guaranteed opportunity. It requires live-state freshness checks, transaction simulation, and risk approval.
- V3 concentrated liquidity, dynamic fees, transfer-tax/rebasing tokens, pool-specific invariant variants, and cross-chain atomicity are unsupported by this model.

## Risk Engine v1 scope

- Requires every supplied provenance record to be live, fresh, and pinned to the quote's exact chain, block number, and block hash.
- Enforces an allowlisted chain, minimum net profit, maximum input amount, maximum gas cost, maximum slippage, and maximum route hops.
- Missing provenance, fixture data, invalid policy bounds, or future quote timestamps cause rejection.
- Approval is a policy assessment only. It is not transaction authorization, simulation evidence, or permission to use mainnet capital.


## Live market snapshot collector

The scanner now has a read-only market snapshot orchestrator for explicitly registered Uniswap-V2-compatible pools. It verifies the RPC chain, captures one latest block header, pins all pool reserve/token-address and ERC-20 metadata reads to that block number, and checks the block hash again after collection to detect a reorg. Pool/token failures are isolated and returned as structured failure records; graph construction still excludes missing or mismatched metadata.

The collector then builds a same-block directed market graph and enumerates bounded simple cycles. The scanner entry point exposes this through `scanRegisteredMarket`, which resolves the selected chain RPC from environment configuration and returns the snapshot result without exposing endpoint credentials. Cycle discovery is topology only, not a profitability claim. The current collector does not discover arbitrary pool addresses, does not support concentrated-liquidity V3 state, and does not yet provide verified per-pool fee configuration, gas conversion, or provider-specific quote orchestration. Only operator-registered V2-compatible pools are read.


## DEX Factory Discovery Engine

The scanner includes a bounded Uniswap-V2-compatible factory discovery component. It reads the canonical `PairCreated(address,address,address,uint256)` event using chunked `eth_getLogs` requests, enforces a maximum scanned block range and pair count, validates token/pair address encoding, and applies optional pair allow/deny lists. Each candidate is checked against factory `getPair(token0, token1)` and non-empty pair bytecode at the selected range-end block before registration in `PoolRegistry`. The selected range-end block hash is checked again after reads; a changed hash aborts the discovery.

Discovery requires an explicit chain-specific factory address, source label, and starting block supplied by the operator. It does not guess deployment addresses, scan an unbounded history, automatically enable a discovered pool, or mark a pool executable. The returned pool registry can be passed to `collectLiveMarketSnapshot` for same-block market reads. This initial adapter is V2-compatible only; concentrated-liquidity V3 factories and pool state require a separate adapter and event schema.


### Factory-to-market pipeline

`scanFactoryAndMarket` composes the factory discovery and market snapshot stages. It first discovers and verifies pairs against the configured factory at a bounded historical range, registers accepted pools in a fresh in-memory `PoolRegistry`, then invokes `collectLiveMarketSnapshot` using the same read-only RPC client. The market snapshot pins its own current block for pool reserves and token metadata, builds the market graph, and discovers bounded cycles. The output keeps factory-discovery provenance separate from current market observations. The CLI `scan:factories` now reports both discovery and market results. This pipeline is not a persistent global pool index: each run starts with a fresh registry and only includes pairs discovered in the requested range. It also does not calculate executable arbitrage profitability, include V3 concentrated-liquidity pools, or authorize transactions.


## Same-block provider quote enforcement

Provider quote readers accept an optional pinned block number. The selected-provider scan can now receive the market snapshot's `blockNumber` and `blockHash`; every provider read is made at that exact block and the returned block number/hash are checked before a quote is accepted. This prevents comparing a DEX route from one block with lender liquidity or fees from another. If the endpoint cannot serve the requested historical block, the provider result is reported as a read failure rather than silently falling back to latest. The scan remains read-only and `executionEnabled: false`.


## Opportunity pricing and provider pipeline hardening

The provider pricing stage validates that every route pool has exactly one explicit fee configuration and that no unrelated pool fee is supplied. Missing, duplicate, unrelated, or invalid fee configurations are returned as structured pricing rejections; they are never silently defaulted and do not escape as unhandled exceptions. Per-hop constant-product output uses integer base-unit arithmetic. The exact lender fee must match the requested asset, amount, chain, and market block before pricing. A priced candidate still requires same-block live provenance and the provider risk gate before it can enter the research ranking. This stage does not perform gas-price conversion, transaction simulation, or execution.


## Pinned Gas Oracle v1

The scanner now includes `readPinnedGasQuote` in `services/scanner/src/gas-oracle.ts`. It verifies the RPC chain, reads the requested block header, obtains EIP-1559 base-fee and median priority-fee data through `eth_feeHistory` for that exact block, and checks the fee-history block reference before returning a quote bound to the block number and hash. Malformed responses, unsupported fee-history RPCs, chain mismatches, and block mismatches fail closed. The quote exposes base fee, priority fee, a conservative max-fee estimate, and a simple gas-price estimate in native chain units.

This is intentionally not yet a start-token gas-cost conversion and is not wired into opportunity ranking. The Profit Engine requires gas cost in the start token's base units; converting native gas cost requires an independently verified same-chain price source, token decimals, quote direction, liquidity/slippage bounds, and matching block provenance. Until that conversion path exists, callers must not substitute the native gas quote into `gasCostInStartToken` or claim net profitability. L2-specific L1 data fees are also not modeled by this v1 reader. The component is read-only and always returns `executionEnabled: false`.


## Read-only Simulation Engine v1

The scanner now includes `simulatePinnedCall` in `services/scanner/src/simulation-engine.ts`. It accepts an explicitly encoded call (sender, target, calldata, optional value/gas limit) and verifies the RPC chain and requested block. It then performs `eth_call` and `eth_estimateGas` against the same block number and re-reads the block hash before returning simulation evidence. Reverts, gas-estimation failures, chain mismatches, unavailable blocks, malformed inputs, and changed block hashes are rejected with structured reason codes.

This is a pinned historical-state RPC simulation, not a local fork. It does not construct protocol calldata, guarantee mempool execution, model future state changes, or submit/sign a transaction. A successful result is evidence that the encoded call succeeded against the selected block state only. The simulation engine remains read-only and always returns `executionEnabled: false`. Fork orchestration and full strategy-specific calldata generation remain separate work.


## Native Gas Cost Conversion v1

`services/scanner/src/gas-cost-converter.ts` converts the pinned native gas quote into the arbitrage start-token base units. The operator must explicitly supply the chain's wrapped-native token address, verified token decimals, start-token metadata, a short V2 conversion route, and an explicit fee for every route pool. Every route edge must match the gas quote's chain, block number, and block hash. The conversion uses integer-only constant-product arithmetic and applies an explicit slippage haircut. Wrapped-native identity conversion is allowed only when the start token is the same address and has 18 decimals.

The helper calculates `gasUsed * maxFeePerGas` plus an optional L1 data fee already denominated in native wei. The caller must only supply the L1 fee after obtaining it from a chain-appropriate, independently verified L2 fee source; this helper does not discover or estimate L1 data fees. It does not assume native coin and wrapped native are interchangeable unless the operator explicitly configures the wrapped-native address. It rejects missing fees, non-contiguous routes, token/block mismatches, invalid decimals, and missing conversion routes. The result remains read-only and `executionEnabled: false`.

The conversion output can be passed to the existing provider opportunity pipeline as `gasCostInStartToken`; the pipeline does not silently estimate or substitute gas costs. No opportunity is considered profitable merely because a native gas quote exists. Full automatic route selection and chain-specific L2 data-fee readers remain future integration work.


## OP Stack L1 Data Fee Reader v1

`readOpStackL1DataFee` reads the OP Stack GasPriceOracle predeploy's `getL1Fee(bytes)` method for a supplied transaction calldata payload. The first supported networks are OP Mainnet (chain ID 10) and Base (8453); other L2s, including Arbitrum, are explicitly rejected until their distinct fee models have a dedicated reader. The call is made at an explicit block, the oracle bytecode is checked at that block, and the block hash is re-read after the call. Malformed calldata, missing oracle code, malformed return data, chain mismatch, and block drift fail closed.

The returned fee is denominated in the chain's native token base units and represents the OP Stack L1 data component only. It must be combined with execution gas from the pinned Gas Oracle, not substituted for it. The gas-cost converter accepts this fee only when chain ID, block number, and block hash match the execution gas quote exactly. The calldata passed to the oracle must be the exact transaction calldata being evaluated; a generic route estimate is not sufficient. This reader is read-only and always returns `executionEnabled: false`.

This is not yet a complete L2 gas model for all supported networks. Arbitrum has a separate fee model and is not approximated using OP Stack logic. The current scanner does not automatically generate the final flashloan transaction calldata, so this reader is an explicit building block until strategy calldata construction is integrated.


## Unified Pinned Gas-Cost Pipeline

`readAndConvertPinnedGasCost` composes the EIP-1559 Gas Oracle, the OP Stack L1 data-fee reader where applicable, and native-to-start-token conversion. It requires an explicit chain and block, gas-used estimate, wrapped-native and start-token decimal metadata, and an explicit same-block V2 conversion route with a fee configuration for every pool. On OP Mainnet and Base, exact strategy transaction calldata is mandatory and is passed to the chain's GasPriceOracle `getL1Fee(bytes)`; the pipeline does not synthesize calldata. On other chains, it does not add an OP Stack fee. Arbitrum remains unsupported by this L1-fee adapter pending a dedicated Arbitrum fee model.

The provider opportunity pipeline can now consume a `GasCostConversion` evidence object directly. It rejects evidence if chain, block number, block hash, or start token differs from the candidate cycle, and uses the converted integer amount as the gas cost in the profit engine. A caller may still supply a preconverted `gasCostInStartToken` for compatibility, but production callers should prefer the evidence-bearing conversion object. If neither is supplied, pricing is rejected. All paths remain read-only and return or preserve `executionEnabled: false`.

The pipeline is a composition primitive, not yet a fully autonomous strategy evaluator: it still needs exact transaction calldata, a valid gas-used estimate, and an explicit route to convert native gas into the opportunity's start token. No unverified fee or token price is inferred.


## Arbitrum Nitro Gas Components Reader v1

`readArbitrumGasComponents` reads the Arbitrum Nitro virtual NodeInterface at `0x...00C8` using `gasEstimateComponents(address,bool,bytes)` at an explicit block. It decodes the four return values: total gas estimate, L1 gas estimate, base fee, and L1 base-fee estimate. The reader derives the L2 gas estimate as total minus L1 and reports the L1 native-fee upper bound as `gasEstimateForL1 * baseFee`, as documented by Arbitrum. The L1 component includes estimation padding and must be labeled as an upper estimate, not an exact settled fee.

The reader validates Arbitrum One chain ID 42161, calldata and target encoding, ABI response, positive base fee, component consistency, and unchanged block hash. NodeInterface is virtual and RPC-intercepted; it is not a deployed contract, so this reader does not require on-chain bytecode at address 0xc8.

The unified gas-cost pipeline now requires exact Arbitrum transaction target and calldata, reads both the pinned EIP-1559 quote and NodeInterface components, verifies the base fee and block hash agree, then computes the conservative native cost as `gasEstimateForL2 * baseFee + l1NativeFeeUpperBound`. The gas converter rejects a mismatch in chain, block, base fee, or L1/L2 component arithmetic. The L1 component remains explicitly labeled as a padded upper estimate. Source basis: official Arbitrum developer documentation, "How to estimate gas" and "NodeInterface".
