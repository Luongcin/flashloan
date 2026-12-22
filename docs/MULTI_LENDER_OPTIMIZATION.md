# Multi-lender / multi-pool optimization

The platform can compare multiple explicitly configured flashloan sources for the same chain and asset. Initial protocol identifiers include Aave V3, Balancer V2 and operator-defined adapters; an identifier is not proof that a production adapter or deployment has been qualified.

## Selection process

1. Require an enabled provider on the requested chain and asset.
2. Require exactly one fresh liquidity observation for each provider, pinned to the same block number and hash as the strategy quote.
3. Require the observed fee to agree with the configured fee source. A disagreement rejects the provider; no fee is guessed.
4. Reject insufficient liquidity, stale observations, disabled providers, duplicate observations and invalid fee data.
5. Compute lender cost in token base units using bigint arithmetic and rank by net profit. Ties are deterministic.
6. Select only a strictly positive net result. If none qualifies, return no selected lender.

## Profit model

`netProfit = grossStrategyProfit - loanFee - gasCost - otherCosts`

Inputs must already be denominated in the borrowed asset's base units. Token conversion, gas estimation, slippage and route execution costs must be supplied by separately verified components. This optimizer does not infer them.

## Safety boundary

The optimizer is a deterministic planning component, not a live liquidity guarantee or execution authorization. The observation source must perform pinned-block reads and be validated against the provider's actual deployed contracts. Provider-specific fee semantics must be confirmed before enabling a provider. Cross-chain borrowing/execution is not treated as atomic. Real execution remains disabled by default.
