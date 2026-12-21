import test from "node:test";
import assert from "node:assert/strict";
import { resolveFlashloanProvider, validateFlashloanProvider } from "../dist/packages/flashloan/src/provider-registry.js";

const provider = {
  id: "operator-aave-ethereum",
  chainId: 1,
  protocol: "aave_v3",
  providerAddress: "0x"+"1".repeat(40),
  supportedAssets: ["0x"+"2".repeat(40)],
  feeBps: 9,
  feeSource: "operator-verified-config:2026-12-21",
  interfaceVersion: "AaveV3-IPool-revision-pinned",
  enabled: true
};
const asset = provider.supportedAssets[0];

test("resolves only an explicitly configured, enabled provider and asset", () => {
  const result = resolveFlashloanProvider([provider], 1, asset, provider.id);
  assert.equal(result.ok, true);
});

test("rejects disabled providers, wrong chains, and unsupported assets", () => {
  const disabled = validateFlashloanProvider({...provider, enabled:false}, 1, asset);
  assert.ok(!disabled.ok && disabled.reasonCodes.includes("PROVIDER_DISABLED"));
  const wrongChain = validateFlashloanProvider(provider, 8453, asset);
  assert.ok(!wrongChain.ok && wrongChain.reasonCodes.includes("PROVIDER_CHAIN_MISMATCH"));
  const unsupported = validateFlashloanProvider(provider, 1, "0x"+"3".repeat(40));
  assert.ok(!unsupported.ok && unsupported.reasonCodes.includes("ASSET_NOT_SUPPORTED"));
});

test("fails closed for missing, ambiguous, malformed, or unverified fee configuration", () => {
  assert.deepEqual(resolveFlashloanProvider([], 1, asset, provider.id), {
    ok:false, reasonCodes:["PROVIDER_NOT_CONFIGURED"]
  });
  const ambiguous = resolveFlashloanProvider([provider, provider], 1, asset, provider.id);
  assert.ok(!ambiguous.ok && ambiguous.reasonCodes.includes("PROVIDER_CONFIGURATION_AMBIGUOUS"));
  const invalid = validateFlashloanProvider({...provider, providerAddress:"0x123", feeBps:NaN, feeSource:""}, 1, asset);
  assert.ok(!invalid.ok);
  if (!invalid.ok) {
    assert.ok(invalid.reasonCodes.includes("PROVIDER_ADDRESS_INVALID"));
    assert.ok(invalid.reasonCodes.includes("FEE_CONFIGURATION_INVALID"));
    assert.ok(invalid.reasonCodes.includes("FEE_SOURCE_MISSING"));
  }
});
