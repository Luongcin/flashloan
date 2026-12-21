# Flashloan provider configuration

Provider support is configuration-driven and disabled by default. No deployment address,
asset list, interface version, or fee is inferred from a protocol name.

Each provider/chain pair must have:
- an operator-supplied deployed provider address;
- an explicit supported-asset allowlist;
- an explicit fee in basis points and a traceable fee source;
- a pinned interface version and independent verification evidence;
- an explicit enablement decision.

The provider registry validates configuration only. It does not prove that a contract
is deployed, that its bytecode matches the expected interface, that the fee is current,
or that liquidity is available. Those checks must be performed against live chain state
before a provider can pass the contract and execution gates.

A provider entry must remain disabled until deployment address, chain identity,
bytecode/interface, fee policy, supported assets, and fork tests are verified.
Ambiguous provider IDs, chain mismatches, malformed addresses, missing fee evidence,
unsupported assets, and disabled entries fail closed.

No transaction submission or signing capability is introduced by this registry.


## Aave V3 Ethereum read-only market probe

The repository includes a read-only probe for the Ethereum Core market reference
`PoolAddressesProvider`:

`0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e`

This is a public protocol address, not a secret and not an enablement switch. The
probe checks the configured RPC chain ID, reads the latest block, then pins all
provider bytecode, `getPool()`, and Pool bytecode reads to that same block number.
It fails closed on chain mismatch, missing code, zero/malformed Pool return data,
or missing RPC configuration.

Run locally after copying `.env.example` to `.env` and setting a read-only
`ETHEREUM_RPC_URL`:

```bash
npm run probe:aave:ethereum
```

A successful result is labeled `contract_presence_verified`. It does **not** prove
that the code matches a trusted implementation, that a reserve is enabled for
flashloans, that liquidity is available, or that the premium is economically
acceptable. Those checks require verified bytecode/source, reserve-level reads,
and fork tests. The probe cannot sign or submit transactions.
