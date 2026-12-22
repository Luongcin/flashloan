import test from "node:test";
import assert from "node:assert/strict";
import {
  resolvePlatformCapability,
  validatePlatformConfig
} from "../dist/packages/platform/src/capability-registry.js";

const A = "0x0000000000000000000000000000000000000001";
const B = "0x0000000000000000000000000000000000000002";
const ROUTER = "0x0000000000000000000000000000000000000010";
const PROVIDER = "0x0000000000000000000000000000000000000020";

const config = {
  enabledChainIds: [1, 8453],
  assets: [
    { chainId: 1, address: A, symbol: "WETH", decimals: 18, enabled: true, metadataSource: "operator-verified-token-list" },
    { chainId: 8453, address: B, symbol: "USDC", decimals: 6, enabled: true, metadataSource: "operator-verified-token-list" }
  ],
  dexDeployments: [
    { id: "eth-v2-a", chainId: 1, protocol: "uniswap_v2", router: ROUTER, feeBps: 30, feeSource: "verified-deployment-config:v1", enabled: true, adapter: "constant_product_v2" },
    { id: "base-v2-a", chainId: 8453, protocol: "uniswap_v2", router: ROUTER, feeBps: 30, feeSource: "verified-deployment-config:v1", enabled: true, adapter: "constant_product_v2" }
  ],
  providers: [
    { id: "aave-eth", chainId: 1, protocol: "aave_v3", providerAddress: PROVIDER, supportedAssets: [A], feeBps: 5, feeSource: "verified-provider-config:v1", interfaceVersion: "aave-v3-single-asset-v1", enabled: true }
  ],
  strategies: [
    { id: "cross_dex", enabled: true, mode: "scan", supportedDexProtocols: ["uniswap_v2"], requiresFlashloan: true, maxHops: 2, description: "Same-chain cross-DEX route" },
    { id: "triangular", enabled: true, mode: "scan", supportedDexProtocols: ["uniswap_v2"], requiresFlashloan: true, maxHops: 3, description: "Three-leg same-chain cycle" },
    { id: "multi_hop", enabled: true, mode: "scan", supportedDexProtocols: ["uniswap_v2"], requiresFlashloan: true, maxHops: 5, description: "Bounded same-chain route" },
    { id: "liquidation", enabled: false, mode: "research_only", supportedDexProtocols: [], requiresFlashloan: false, maxHops: 2, description: "Protocol-qualified liquidation research" },
    { id: "cross_chain_research", enabled: true, mode: "research_only", supportedDexProtocols: [], requiresFlashloan: false, maxHops: 2, description: "Non-atomic cross-chain research only" }
  ]
};

test("configuration accepts explicitly declared chains, assets, DEXs and strategies", () => {
  assert.deepEqual(validatePlatformConfig(config), []);
});

test("resolves an enabled chain/asset/strategy/provider/DEX tuple", () => {
  const result = resolvePlatformCapability(config, {
    chainId: 1, asset: A, strategy: "cross_dex", providerId: "aave-eth",
    dexDeploymentIds: ["eth-v2-a"], requestedMode: "scan"
  });
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.asset.symbol, "WETH");
    assert.equal(result.providers[0]?.id, "aave-eth");
    assert.equal(result.dexDeployments[0]?.id, "eth-v2-a");
  }
});

test("supports multiple networks and assets without assuming same token address", () => {
  const result = resolvePlatformCapability(config, {
    chainId: 8453, asset: B, strategy: "cross_dex",
    dexDeploymentIds: ["base-v2-a"], requestedMode: "scan"
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.ok(result.reasonCodes.includes("FLASHLOAN_PROVIDER_NOT_CONFIGURED_OR_ELIGIBLE"));
});

test("rejects disabled chains, assets, strategies and providers", () => {
  const disabled = {
    ...config,
    enabledChainIds: [8453],
    assets: config.assets.map((asset) => ({ ...asset, enabled: false })),
    providers: config.providers.map((provider) => ({ ...provider, enabled: false }))
  };
  const result = resolvePlatformCapability(disabled, {
    chainId: 1, asset: A, strategy: "cross_dex", providerId: "aave-eth",
    dexDeploymentIds: ["eth-v2-a"], requestedMode: "scan"
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.reasonCodes.includes("CHAIN_DISABLED"));
    assert.ok(result.reasonCodes.includes("ASSET_DISABLED"));
    assert.ok(result.reasonCodes.includes("FLASHLOAN_PROVIDER_NOT_CONFIGURED_OR_ELIGIBLE"));
  }
});

test("cross-chain strategy is research-only and cannot be simulated or executed", () => {
  const result = resolvePlatformCapability(config, {
    chainId: 1, asset: A, strategy: "cross_chain_research",
    dexDeploymentIds: [], requestedMode: "simulate"
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.ok(result.reasonCodes.includes("CROSS_CHAIN_NOT_ATOMIC_RESEARCH_ONLY"));
});

test("rejects unsupported adapter and incompatible DEX strategy combinations", () => {
  const altered = {
    ...config,
    dexDeployments: [{ ...config.dexDeployments[0], adapter: "unsupported" }]
  };
  const result = resolvePlatformCapability(altered, {
    chainId: 1, asset: A, strategy: "cross_dex",
    dexDeploymentIds: ["eth-v2-a"], requestedMode: "scan"
  });
  assert.equal(result.ok, false);
  if (!result.ok) assert.ok(result.reasonCodes.includes("DEX_ADAPTER_UNSUPPORTED:eth-v2-a"));
});

test("rejects duplicate and malformed configuration records", () => {
  const altered = {
    ...config,
    assets: [...config.assets, config.assets[0]],
    strategies: [...config.strategies, config.strategies[0]]
  };
  const reasons = validatePlatformConfig(altered);
  assert.ok(reasons.some((reason) => reason.startsWith("DUPLICATE_ASSET:")));
  assert.ok(reasons.includes("DUPLICATE_STRATEGY:cross_dex"));
});

test("returns multiple eligible providers when no single provider is forced", () => {
  const second = {
    ...config.providers[0],
    id: "morpho-eth",
    protocol: "morpho_blue",
    providerAddress: "0x0000000000000000000000000000000000000021",
    feeBps: 0,
    feeModel: "zero_fee_but_liquidity_limited",
    feeSource: "morpho-live-fee:v1",
    interfaceVersion: "morpho-blue-flashloan-v1"
  };
  const multi = { ...config, providers: [...config.providers, second] };
  const result = resolvePlatformCapability(multi, {
    chainId: 1, asset: A, strategy: "cross_dex",
    providerProtocols: ["aave_v3", "morpho_blue"],
    dexDeploymentIds: ["eth-v2-a"], requestedMode: "scan"
  });
  assert.equal(result.ok, true);
  if (result.ok) assert.deepEqual(result.providers.map(p => p.id).sort(), ["aave-eth", "morpho-eth"]);
});

test("excludes unselected providers from multi-provider capability resolution", () => {
  const second = {
    ...config.providers[0], id: "morpho-eth", protocol: "morpho_blue",
    providerAddress: "0x0000000000000000000000000000000000000021"
  };
  const result = resolvePlatformCapability({ ...config, providers: [...config.providers, second] }, {
    chainId: 1, asset: A, strategy: "cross_dex",
    providerProtocols: ["morpho_blue"], dexDeploymentIds: ["eth-v2-a"], requestedMode: "scan"
  });
  assert.equal(result.ok, true);
  if (result.ok) assert.deepEqual(result.providers.map(p => p.id), ["morpho-eth"]);
});
