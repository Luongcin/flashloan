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
