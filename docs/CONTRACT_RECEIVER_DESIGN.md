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

## Aave V3 adapter — initial implementation

An initial single-asset Aave V3 adapter now exists at
`contracts/src/adapters/AaveV3FlashloanAdapter.sol`. It resolves the Pool through a
configured `IPoolAddressesProvider.getPool()`, pins that Pool for the active call,
and implements Aave's native `executeOperation(asset, amount, premium, initiator, params)`
callback. The adapter receives the Aave loan, forwards the borrowed asset to the
normalized receiver, forwards the normalized callback, pulls principal plus premium
back from the receiver, and approves the pinned Pool for exact repayment.

The adapter expects the configured provider to be the Aave V3
`PoolAddressesProvider` for the intended chain. Aave's Ethereum address book currently
lists `0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e` as the Ethereum
PoolAddressesProvider; this is a reference value, not an enabled repository setting.
The Pool address must be resolved from `getPool()` and checked against the live chain.
Do not hardcode the Pool proxy or infer support for other chains from this entry.

This adapter is an initial integration, not production-ready: it has mock-based tests
only, no verified fork test, no live bytecode attestation, no asset liquidity check,
and no audit. It supports only Aave V3 `flashLoanSimple` for one asset. It does not
support multi-asset `flashLoan`, debt modes, or other providers.

## Mandatory work before deployment

- Implement a provider-specific adapter against verified deployed ABI and bytecode.
- Add provider-specific premium caps and fee verification.
- Implement the strategy hook with fixed router, selector, token, route, deadline,
  and slippage allowlists. Never accept arbitrary target addresses or unrestricted calldata.
- Add tests for callback spoofing, wrong asset/amount, reentrancy, malicious tokens,
  fee-on-transfer behavior, approvals, pause, and repayment.
- Add Foundry fuzz, invariant, and fork tests against each actual provider. The current Foundry CI run compiles Solidity 0.8.24 and passes 12 mock-provider tests; this is not a live-provider fork test.
- Pin Solidity compiler, optimizer, EVM target, dependency versions, and reproducible builds.
- Obtain independent contract security review before deployment.

## Important limitation

The normalized adapter interface is internal; real providers do not necessarily expose
this ABI. Each provider needs a wrapper that validates its native callback semantics.
The base is abstract and deliberately does not implement swaps. G5 cannot pass until
adapters, tests, fork evidence, and review are complete.


## V2 arbitrage receiver strategy scaffold

`contracts/src/V2ArbitrageReceiver.sol` now supplies one concrete implementation of the abstract strategy hook. It accepts a bounded sequence of 2–4 exact-input V2 router swaps, with 2–5 unique tokens per hop, a maximum 5-minute deadline, per-router and per-token owner allowlists, and an explicit minimum output for every hop. The route must start with the borrowed asset and finish in that same asset. Each router approval is set to the exact input and reset to zero after the swap; output is verified from the receiver's actual token balance delta as well as the router return values. The receiver finally requires enough borrowed-asset balance for principal plus premium.

This contract is deliberately restricted to known V2-style `swapExactTokensForTokens` routers. It does not support arbitrary calls, V3 concentrated liquidity, fee-on-transfer/rebasing tokens, native-asset routes, or multi-asset flashloans. A route that uses the same router multiple times is permitted only if that router is individually allowlisted; token cycles inside one router path are rejected. The owner must separately allowlist every intermediate token.

Foundry tests in `contracts/test/V2ArbitrageReceiver.t.sol` exercise a mocked two-router profitable path, exact repayment, allowance cleanup, router allowlist enforcement, deadline expiry, slippage failure, and open-route rejection. Passing mock tests do not prove compatibility with a real router or lender. Before any deployment, add fork tests against each exact router/provider deployment and token pair, inspect token behavior, audit the strategy payload, and complete independent security review. Execution remains disabled in the scanner.


## Off-chain V2 StrategyData ABI encoder

`services/scanner/src/v2-strategy-encoder.ts` now encodes the exact dynamic tuple expected by `abi.decode(data, (StrategyData))` in `V2ArbitrageReceiver`. It handles the nested dynamic array offsets for `SwapStep[]` and each `address[]` path. Before encoding, it enforces 2–4 steps, 2–5 unique tokens per path, positive per-step minimum output, connected step inputs, a closed route ending in the borrowed asset, and a deadline no more than 300 seconds ahead.

The encoder returns only the `StrategyData` bytes intended for the `data` argument of `requestFlashloan`. It does not encode the outer function selector/call, does not infer router addresses from pool addresses, does not sign, and does not submit. Router/token allowlist checks still occur on-chain; off-chain validation is not a security boundary. The next integration must use verified chain-specific router mappings and an ABI implementation validated against Solidity decoding before passing the resulting full call to the pinned simulation engine.


### Complete receiver call encoding

The scanner encoder now also implements Ethereum Keccak-256 (legacy Keccak padding, explicitly not NIST SHA3-256) and uses it to derive the selector for the canonical signature `requestFlashloan(address,uint256,bytes)`. `encodeV2RequestFlashloanCall` returns the receiver contract as `to` and the complete ABI calldata containing the borrowed asset, amount, and encoded strategy bytes. It validates non-empty even-length strategy bytes and positive loan amounts. Tests include the canonical ERC-20 `transfer(address,uint256)` selector vector (`0xa9059cbb`) as a guard against accidentally using SHA3-256.

This output is suitable as the `to` and `data` pair for the existing read-only pinned simulation API, but no orchestration is performed automatically yet. The receiver address, asset, amount, strategy, router allowlist, provider configuration, and chain must be independently validated by the caller. The encoder does not sign or broadcast, and the scanner's execution flag remains false.


### V2 strategy-to-simulation orchestration

`services/scanner/src/v2-strategy-simulation.ts` now connects the two encoders to the existing read-only simulation engine. It checks the RPC chain, reads the requested block timestamp, derives a bounded default deadline (or accepts an explicit deadline), encodes the nested strategy and outer receiver call, and invokes `eth_call` plus `eth_estimateGas` at the requested block. It also compares the block hash used to derive the deadline with the hash returned by the simulation engine; any change is rejected.

The simulation must be sent from the receiver's configured owner address. The receiver must already be deployed and configured on the selected chain, with the provider adapter, asset policy, router allowlist, and token allowlist correct. A successful result proves only that this exact call did not revert under the selected RPC's pinned-block simulation semantics; it does not prove inclusion, future profitability, transaction ordering, or mainnet execution. No transaction is signed or submitted.


## Verified V2 router / pool compatibility gate

`services/scanner/src/v2-router-registry.ts` adds a fail-closed verification gate for the exact router, factory, and pool tuple supplied by an operator. It does not infer a router from a pool or factory and does not ship guessed router addresses. The deployment record must carry an HTTPS source reference and is explicitly marked non-executable.

At one pinned block, the verifier checks the RPC chain ID, bytecode at router/factory/pool, `router.factory()`, `factory.getPair(token0,token1)`, and the pool's `token0()` / `token1()`. It then re-reads the block hash to reject a reorg. Any missing code, mismatched factory/pair/tokens, malformed ABI response, chain mismatch, or block-hash change rejects the candidate. The returned evidence records the block number/hash and keeps `executionEligible: false`.

This proves only that the supplied addresses expose the expected V2 factory/pool linkage at the pinned block. It does not prove that every router method is safe, that the router is audited, or that a particular swap will be profitable. The current receiver supports only the exact V2 `swapExactTokensForTokens` interface; each deployment still needs source/ABI review and fork tests before it can be considered for any future execution pathway. No router addresses are automatically enabled and no transactions are signed or submitted.


The route-level verifier also checks every adjacent token pair in every router step against a concrete pool address supplied for that hop. It rejects missing or extra pool mappings and cross-chain router records, and returns one block number/hash for the entire route. This is a compatibility evidence stage only; it is not yet automatically wired into `simulateV2FlashloanStrategy`, so callers must explicitly run the verifier and compare its pinned block evidence before simulation. Pool addresses are not inferred from token symbols or guessed from router names.


## Mandatory route verification before V2 strategy simulation

`simulateV2FlashloanStrategy` now requires an explicit `routerSteps` mapping alongside the encoded swap steps. Each entry must match the encoded router address and token path exactly, and must include one concrete factory pool address for every adjacent token pair. Before it builds receiver calldata or invokes the receiver, the function verifies router/factory/pool bytecode and linkage at the requested pinned block. A mismatch, missing mapping, failed RPC read, or block-hash disagreement returns a rejected result and does not call the receiver.

This gate is intentionally strict: deployments and pool addresses must be supplied by an operator with an HTTPS source reference; no router or pool is guessed. It verifies V2 factory/pair linkage only. It does not establish router audit status, token safety, price correctness, liquidity sufficiency, profitability, or protocol/provider compatibility. A successful result remains an `eth_call` simulation only, with `executionEnabled: false`; no signing or transaction submission exists.


## Provider–router compatibility gate

The provider quote layer and V2 router/pool registry are independent evidence sources; neither proves that the receiver can complete the lender callback. `services/scanner/src/provider-router-compatibility.ts` adds a fail-closed join over provider protocol, chain, provider address, asset, amount, pinned block/hash, router verification evidence, and an explicit adapter capability.

Provider callback families are intentionally distinct:

| Provider | Provider callback family | Receiver bridge required |
| --- | --- | --- |
| Aave V3 / SparkLend | `executeOperation` | Protocol adapter to normalized `onFlashloan` |
| Balancer V2 / V3 | `receiveFlashLoan` | Protocol adapter to normalized `onFlashloan` |
| Morpho Blue | `onMorphoFlashLoan` | Protocol adapter to normalized `onFlashloan` |
| Maker DssFlash / ERC-3156 lender | `onFlashLoan` (ERC-3156) | Protocol adapter to normalized `onFlashloan` |
| Uniswap V2 flash swap | `uniswapV2Call` | Separate pair callback/repayment adapter; not a standard lender adapter |

**Current implementation status:** `FlashloanReceiverBase` consumes the normalized `IFlashloanProviderAdapter.flashLoan(...)` and `onFlashloan(...)` interface. The repository now contains experimental provider-specific adapters for Aave V3, SparkLend, Balancer V2, Balancer V3, Morpho Blue, Maker/Sky DssFlash, generic ERC-3156 lenders, and Uniswap V2 flash swaps. These adapters have mock-based tests only; none has completed live deployment verification, provider fork testing, or independent audit. The compatibility gate must continue to reject any adapter capability not explicitly registered with verified provider/chain evidence and a completed test status. No provider is declared production-compatible or execution-eligible.

The compatibility result is always `executionEligible: false`. This is a pre-simulation structural gate, not an audit, profitability proof, token-safety assessment, or permission to submit transactions.


## Aave V3 normalized provider adapter (experimental)

`contracts/src/adapters/AaveV3ProviderAdapter.sol` implements the Aave V3 `flashLoanSimple` callback bridge. The adapter itself is the Aave receiver; it forwards the principal to the single bound normalized receiver, invokes `onFlashloan`, pulls principal plus premium back from that receiver, and approves the Aave Pool for exact repayment. It checks Pool caller, Aave initiator, expected asset/amount, one active callback, normalized receiver identity, and post-loan repayment/allowance state.

Deployment avoids a circular immutable-address dependency: deploy the adapter with the Pool and owner, deploy the strategy receiver using the adapter address, then the owner binds that receiver exactly once with `setReceiver`. The receiver cannot be changed afterward.

`contracts/test/AaveV3ProviderAdapter.t.sol` tests the bridge using local mocks: callback/repayment, unauthorized caller, receiver rebinding, premium-cap rejection, and callback rejection. These tests do **not** prove compatibility with a live Aave Pool or fork. Aave's official deployed Pool address and the receiver's provider wiring still require chain-specific RPC verification and fork tests. The adapter is unaudited, experimental, and remains execution-disabled. No other provider family is supported by this adapter.


## Balancer V2 normalized provider adapter (experimental)

`contracts/src/adapters/BalancerV2ProviderAdapter.sol` implements the Balancer V2 Vault's `flashLoan(recipient, tokens, amounts, userData)` and `receiveFlashLoan(tokens, amounts, feeAmounts, userData)` flow. It deliberately requests exactly one asset because the current normalized receiver callback represents one asset per loan. The adapter validates the Vault caller, active loan state, one-element callback arrays, exact asset and amount, forwards principal and the Vault-supplied fee to the bound receiver, pulls principal plus fee back, and grants the Vault an exact temporary allowance.

The receiver is bound once by the adapter owner after deployment. `contracts/test/BalancerV2ProviderAdapter.t.sol` contains five mock-based tests for callback/repayment, unauthorized callers, receiver rebinding, fee-cap rejection, false normalized callbacks, and unexpected multi-asset callbacks (six tests total).

This adapter is **not** a Balancer V3 adapter. The Balancer V3 Vault uses a different interface and must have a separate implementation. Mock tests do not establish compatibility with a live Balancer V2 Vault, deployed Vault address, chain-specific configuration, or real token behavior. The adapter remains unaudited and execution-disabled.


## Morpho Blue normalized provider adapter (experimental)

`contracts/src/adapters/MorphoBlueProviderAdapter.sol` bridges Morpho Blue's
`flashLoan(token, assets, data)` and `onMorphoFlashLoan(assets, data)` callback
to the normalized receiver. It is deliberately single-asset and single-receiver:
the adapter validates the Morpho caller, active request, exact amount, and one-shot
callback; forwards the borrowed token to the receiver; invokes the normalized callback
with a zero premium; pulls the principal back; and grants Morpho an exact temporary
allowance for repayment.

The receiver is bound once by the adapter owner after deployment. The tests in
`contracts/test/MorphoBlueProviderAdapter.t.sol` use a local mock core and token
to cover callback/repayment, unauthorized requesters, receiver rebinding, rejected
receiver callbacks, spoofed callbacks, and zero-amount requests.

Morpho Blue flashloans have no protocol fee, so this adapter reports premium zero.
This does not mean the complete strategy is cost-free: gas and any strategy-specific
costs remain outside this callback. Mock tests do not establish compatibility with a
live Morpho Blue deployment, a chain-specific address, or real token behavior.
The adapter is unaudited, experimental, and execution-disabled.


## SparkLend normalized provider adapter (experimental)

`contracts/src/adapters/SparkLendProviderAdapter.sol` implements a single-asset
bridge using the Aave-V3-derived Pool `flashLoanSimple` and
`executeOperation(asset, amount, premium, initiator, params)` ABI. It checks the
configured Pool caller, adapter initiator, active request, exact asset and amount,
and one-shot callback; forwards the loan to the bound normalized receiver; relays
the Pool-supplied premium; pulls principal plus premium back; and approves the Pool
for the exact repayment amount.

This adapter is separate from the Aave V3 adapter so SparkLend deployments and
configuration can be independently verified. It does not resolve a PoolAddressesProvider
or assume an address is valid on any chain. The operator must supply the exact SparkLend
Pool after verifying the official deployment and its live bytecode/ABI on the target
chain. The test suite in `contracts/test/SparkLendProviderAdapter.t.sol` covers
mock callback/repayment, unauthorized requesters, receiver rebinding, premium-cap
rejection, and a rejected normalized callback.

The mock tests do not prove compatibility with a live SparkLend Pool, reserve
configuration, token behavior, or chain-specific deployment. The adapter is
unaudited, experimental, and execution-disabled. It supports only the simple
single-asset flashloan path; no debt modes or multi-asset borrowing.


## Maker/Sky DssFlash ERC-3156 provider adapter (experimental)

`contracts/src/adapters/MakerDssFlashProviderAdapter.sol` bridges the Maker/Sky
DssFlash `flashLoan(receiver, token, amount, data)` entry point to the normalized
receiver. DssFlash follows ERC-3156: the lender calls
`onFlashLoan(initiator, token, amount, fee, data)`, expects the exact
`keccak256("ERC3156FlashBorrower.onFlashLoan")` return value, and pulls
principal plus fee from the borrower after the callback. The adapter validates
the lender caller, adapter initiator, active request, exact asset and amount,
and one-shot callback; forwards the principal and fee to the normalized callback;
pulls the exact repayment back; then grants the lender an exact allowance.

The adapter is bound to one operator-supplied lender address and one receiver.
It does not infer or hardcode a DssFlash address, discover the DAI/DssFlash
deployment, or attest live bytecode. The operator must verify the official
DssFlash deployment, ABI, token support, and live chain state before considering
any fork test. Tests in `contracts/test/MakerDssFlashProviderAdapter.t.sol`
use mocks and cover callback/repayment, unauthorized requesters, receiver
rebinding, fee-cap rejection, normalized callback rejection, and a false lender
result.

These mock tests do not prove compatibility with a live DssFlash deployment,
DAI token behavior, fee configuration, or any chain-specific deployment.
The adapter is unaudited, experimental, single-asset, and execution-disabled.


## Balancer V3 Vault transient-accounting adapter (experimental)

`contracts/src/adapters/BalancerV3ProviderAdapter.sol` intentionally does not
reuse Balancer V2's `flashLoan/receiveFlashLoan` interface. Balancer V3's documented
flow is `unlock` → callback → `sendTo` → token repayment → `settle`. The adapter
requests one asset by calling Vault `unlock`, authenticates the Vault's
`unlockCallback(address,uint256,bytes)`, sends the borrowed asset to the normalized
receiver, collects the principal back, transfers it to the Vault, and requires
`settle` to credit the exact borrowed amount. The V3 unlock flow has no fee
argument in this adapter, so the normalized callback receives premium zero.

The compatibility registry now distinguishes `balancer_v3_unlock_callback`
from Balancer V2's `balancer_receive_flash_loan`. The adapter is single-asset,
bound to one operator-supplied Vault and receiver, and does not guess or enable
chain-specific Vault addresses. The test suite in
`contracts/test/BalancerV3ProviderAdapter.t.sol` uses a transient-accounting
mock and covers successful unlock/settlement, unauthorized requesters,
receiver rebinding, callback rejection, and callback spoofing.

Mock tests do not establish compatibility with a live Balancer V3 Vault,
token behavior, exact deployment configuration, or fork execution. The adapter
is unaudited, experimental, and execution-disabled.


## Uniswap V2 same-token flash-swap adapter (experimental)

`contracts/src/adapters/UniswapV2FlashSwapAdapter.sol` adapts the Uniswap V2
pair callback to the normalized receiver callback. It is not a lender-style
`flashLoan` implementation: the adapter calls the configured pair's
`swap(amount0Out, amount1Out, adapter, data)`, receives the pair's
`uniswapV2Call(sender, amount0, amount1, data)`, and returns the borrowed
asset plus the same-token repayment required by the pair invariant.

The adapter requires an owner-configured receiver and an owner-configured
asset/pair mapping. During pair configuration it verifies that the asset is
one of the pair's tokens and that the configured factory's `getPair(token0,
token1)` returns that exact pair. The callback authenticates the configured
pair and `sender == address(this)`, checks the exact borrowed side and amount,
and only then invokes the normalized callback.

This initial implementation supports only one borrowed asset and repayment in
that same asset using the canonical 0.30% V2 fee formula:
`ceil(amount * 1000 / 997)`. It does not support repayment in the other pair
token, noncanonical V2 forks with different fee parameters, fee-on-transfer or
rebasing tokens, multiple pair hops, or arbitrary external calls. The pair
must be explicitly verified and allowlisted by the operator.

`contracts/test/UniswapV2FlashSwapAdapter.t.sol` uses a mock V2 pair that
enforces the adjusted constant-product invariant. Tests cover successful
same-token repayment, unauthorized requesters, unregistered assets, spoofed
callbacks, receiver rejection, and immutable one-time configuration. These
mock tests do not establish compatibility with a live factory/pair deployment,
real token behavior, or fork execution. The adapter is experimental, unaudited,
and execution-disabled.


## Generic ERC-3156 normalized provider adapter (experimental)

`contracts/src/adapters/ERC3156ProviderAdapter.sol` implements the standard
ERC-3156 lender interface using an operator-supplied lender address. It queries
`maxFlashLoan(token)` and `flashFee(token, amount)` before requesting a loan,
then requires the callback fee to equal that pinned in-transaction quote. It
authenticates the lender, adapter initiator, active request, exact token and
amount, and one-shot callback; checks the ERC-3156 magic return value; forwards
principal to the one-time owner-bound normalized receiver; and grants the lender
an exact temporary repayment allowance after pulling principal plus fee from
the receiver.

The owner binds one receiver exactly once after deployment. The adapter does not
discover lenders, infer a provider from a protocol label, or hardcode any lender
address. A deployment must first verify that the concrete lender implements the
standard ERC-3156 ABI and callback/repayment semantics on the target chain.
Maker/Sky DssFlash retains its separate adapter because its deployed interface
and operational verification must be treated independently.

`contracts/test/ERC3156ProviderAdapter.t.sol` adds local mock tests for callback
and exact repayment, unauthorized requests, receiver rebinding, fee-cap
rejection by the normalized receiver, callback rejection, spoofed callback, and
a lender returning false. These are mock-only tests. They do not attest a live
lender, token behavior, chain deployment, or fork execution. The adapter is
experimental, unaudited, single-asset, single-receiver, and execution-disabled.


## Unified provider adapter registry

`services/scanner/src/provider-adapter-registry.ts` is the single source-code
capability map for the eight provider families selectable in the Control Center.
It maps each protocol to its concrete Solidity adapter path, test path, and real
provider callback family. `listProviderAdapterBindings(chainId)` joins this
capability map to the official per-chain provider deployment catalog, and
`getProviderAdapterCandidates(chainId)` exposes the joined read-only view to
the scanner.

The registry deliberately distinguishes source implementation from deployed
adapter evidence. Current adapters are recorded as `mock_tested_only`; their
binding has `deploymentVerified: false` and `executionEligible: false`.
The presence of a provider's official Pool, Vault, or lender address does not
mean the adapter contract itself is deployed or configured. The generic
ERC-3156 entry is not a global lender: an operator must register a concrete
lender address with HTTPS provenance before it can be quoted or considered.

This registry is a capability and planning layer, not a live on-chain adapter
deployment registry. It does not infer adapter addresses, mark any provider
production-ready, or authorize transactions. Live adapter deployment,
bytecode/source verification, protocol fork tests, security review, and
explicit operator configuration remain mandatory before the compatibility gate
could accept a real adapter capability.


## Pinned adapter deployment verification (read-only)

`services/scanner/src/adapter-deployment-verifier.ts` and
`verifyConfiguredAdapterDeployment` add a fail-closed first deployment check
for an operator-supplied adapter address, provider address, normalized receiver,
and owner. The verifier pins one block, checks the RPC chain ID and bytecode at
all three addresses, reads the adapter's public `owner()`, provider getter
(`pool()`, `vault()`, `morpho()`, `lender()`, or `factory()`), and
`receiver()`, then re-reads the block hash to reject a reorg.

A successful result is named `verified_for_fork_testing`, not production-ready.
It proves only that code exists and the adapter's exposed address bindings match
the operator's supplied values at that block. It does not prove source-code
equivalence, proxy implementation correctness, callback ABI semantics, token
compatibility, protocol state, liquidity, or profitability. Callback ABI review,
provider-specific fork testing, and independent audit remain explicitly
required. Every result has `executionEligible: false`; no transaction can be
signed or submitted by this verifier.

No adapter deployment addresses are embedded in the repository. Operators must
supply the exact addresses and RPC configuration for the target chain. Missing
code, chain mismatch, getter mismatch, RPC failure, or block-hash change must
not be treated as readiness.
