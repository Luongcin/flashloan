# Running the live Aave V3 read-only probe from an iPhone

This workflow lets an operator run the Ethereum Aave V3 deployment-presence probe from GitHub's website or mobile app. It performs JSON-RPC reads only. It does not sign, submit, or simulate a transaction and does not require a wallet private key.

## One-time setup

1. Open the repository's **Settings → Secrets and variables → Actions**.
2. Create a repository secret named `ETHEREUM_RPC_URL`.
3. Set its value to an HTTPS Ethereum mainnet JSON-RPC endpoint from a provider you trust. Do not put the endpoint in an issue, chat, commit, or workflow input.
4. Keep the default provider address unless you have independently verified a different Ethereum Aave V3 PoolAddressesProvider address.

The workflow intentionally does not print the RPC URL or save it as an artifact.

## Run it

1. Open the repository's **Actions** tab.
2. Select **Read-only Aave V3 Ethereum Probe**.
3. Tap **Run workflow**.
4. Keep the default provider address and start the run.
5. Open the run and inspect the **Verify live Aave deployment (read-only)** job log.

A successful probe should report the expected Ethereum chain ID, a non-empty provider contract code, a Pool address resolved through the provider at the pinned block, and non-empty Pool contract code. Preserve the JSON result and block provenance as evidence.

## What this does not prove

A successful presence probe does not prove that any reserve is active, flashloan borrowing is enabled, an asset has sufficient liquidity, the current premium, a route's profitability, or that the receiver is safe to deploy. It is not a fork test or a security audit. The workflow must remain read-only.

## Troubleshooting

- **Missing ETHEREUM_RPC_URL**: add the repository secret exactly as named above.
- **RPC/network error**: check the provider endpoint, quota, and Ethereum mainnet access. Never paste a secret endpoint into a public issue.
- **Wrong chain ID**: the configured endpoint is not connected to Ethereum mainnet.
- **Empty provider or Pool code**: stop; do not treat the deployment as verified. Re-check the address and RPC endpoint.
- **Workflow not visible**: confirm the workflow file exists on the default branch and refresh the Actions page.

## Evidence boundary

The workflow's successful exit is evidence only for the checks implemented by `probe-aave-v3.mjs`. Reserve-level checks, premium reads, a local fork test, and independent contract/interface verification remain separate engineering gates.
