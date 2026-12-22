import test from "node:test";
import assert from "node:assert/strict";
import { getProviderAdapterDefinition, listProviderAdapterBindings, createOperatorErc3156Binding } from "../dist/services/scanner/src/provider-adapter-registry.js";

test("defines distinct callback and adapter source for all eight provider families", () => {
  const protocols = ["aave_v3","balancer_v2","balancer_v3","morpho_blue","spark_lend","maker_dss_flash","erc3156_generic","uniswap_v2_flash_swap"];
  for (const protocol of protocols) {
    const item = getProviderAdapterDefinition(protocol);
    assert.ok(item, protocol);
    assert.ok(item.contractPath.endsWith(".sol"));
    assert.ok(item.testPath.endsWith(".t.sol"));
    assert.equal(item.executionEligible, false);
    assert.equal(item.supportsMultiAsset, false);
  }
});

test("joins official deployment records to adapter definitions without claiming adapter deployment", () => {
  const bindings = listProviderAdapterBindings(1);
  assert.ok(bindings.length >= 7);
  assert.ok(bindings.some(x => x.protocol === "aave_v3"));
  assert.ok(bindings.some(x => x.protocol === "maker_dss_flash"));
  for (const binding of bindings) {
    assert.equal(binding.deploymentVerified, false);
    assert.equal(binding.executionEligible, false);
    assert.equal(binding.verificationStatus, "mock_tested_only");
  }
});

test("requires concrete operator-supplied ERC-3156 lender and HTTPS provenance", () => {
  const binding = createOperatorErc3156Binding({
    chainId: 1,
    lenderAddress: "0x0000000000000000000000000000000000001234",
    sourceUrl: "https://example.org/lender-addresses",
    sourceCheckedAt: "2026-12-22T00:00:00.000Z",
  });
  assert.equal(binding.protocol, "erc3156_generic");
  assert.equal(binding.deploymentVerified, false);
  assert.equal(binding.executionEligible, false);
  assert.throws(() => createOperatorErc3156Binding({
    chainId: 1, lenderAddress: "0x0000000000000000000000000000000000000000",
    sourceUrl: "https://example.org", sourceCheckedAt: "2026-12-22",
  }));
  assert.throws(() => createOperatorErc3156Binding({
    chainId: 1, lenderAddress: "0x0000000000000000000000000000000000001234",
    sourceUrl: "http://example.org", sourceCheckedAt: "2026-12-22",
  }));
});

test("never marks adapter definitions as production-ready based on mock tests", () => {
  for (const item of Object.values({
    a: getProviderAdapterDefinition("aave_v3"),
    b: getProviderAdapterDefinition("balancer_v2"),
    c: getProviderAdapterDefinition("balancer_v3"),
    d: getProviderAdapterDefinition("morpho_blue"),
    e: getProviderAdapterDefinition("spark_lend"),
    f: getProviderAdapterDefinition("maker_dss_flash"),
    g: getProviderAdapterDefinition("erc3156_generic"),
    h: getProviderAdapterDefinition("uniswap_v2_flash_swap"),
  })) assert.notEqual(item?.verificationStatus, "implemented_and_tested");
});
