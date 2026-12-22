import test from "node:test";
import assert from "node:assert/strict";
import { PROVIDER_DEPLOYMENTS, PROVIDER_DEPLOYMENT_GAPS, listProviderDeployments, getProviderDeployment } from "../dist/services/scanner/src/provider-deployments.js";
import { ReadOnlyRpcClient } from "../dist/services/scanner/src/rpc-client.js";
import { verifyProviderDeploymentCode } from "../dist/services/scanner/src/provider-verifier.js";

test("official deployment catalog has valid unique records and fails closed for execution", () => {
  const ids = new Set();
  for (const item of PROVIDER_DEPLOYMENTS) {
    assert.match(item.address, /^0x[0-9a-fA-F]{40}$/);
    assert.ok(item.chainId > 0);
    assert.ok(item.sourceUrl.startsWith("https://"));
    assert.equal(item.executionEligible, false);
    assert.equal(item.status, "official_registry_address");
    assert.ok(!ids.has(item.id), `duplicate ${item.id}`);
    ids.add(item.id);
  }
  assert.equal(PROVIDER_DEPLOYMENTS.length, ids.size);
});

test("catalog covers sourced Aave, Balancer V2/V3, Morpho, Spark and Uniswap V2 deployments", () => {
  for (const chainId of [1, 42161, 8453, 56, 137, 10, 43114]) {
    assert.equal(listProviderDeployments(chainId, "aave_v3").length, 1, `Aave ${chainId}`);
    assert.equal(listProviderDeployments(chainId, "balancer_v2").length, 1, `Balancer V2 ${chainId}`);
    assert.equal(listProviderDeployments(chainId, "morpho_blue").length, 1, `Morpho ${chainId}`);
    assert.equal(listProviderDeployments(chainId, "uniswap_v2_flash_swap").length, 1, `Uniswap V2 ${chainId}`);
  }
  assert.equal(listProviderDeployments(1, "spark_lend").length, 1);
  assert.equal(listProviderDeployments(8453, "spark_lend").length, 0);
  assert.equal(listProviderDeployments(1, "balancer_v3").length, 1);
  assert.equal(listProviderDeployments(56, "balancer_v3").length, 0);
});

test("generic ERC-3156 and Maker DssFlash are explicitly held out pending exact lender addresses", () => {
  assert.deepEqual(PROVIDER_DEPLOYMENT_GAPS.map(x => x.protocol), ["erc3156_generic"]);\n  assert.equal(getProviderDeployment("maker-dss-flash-1")?.chainId, 1);
  assert.equal(listProviderDeployments(undefined, "erc3156_generic").length, 0);
  assert.equal(listProviderDeployments(1, "maker_dss_flash").length, 1);\n  assert.equal(listProviderDeployments(42161, "maker_dss_flash").length, 0);
});

test("deployment lookup returns only exact known IDs", () => {
  assert.equal(getProviderDeployment("aave-v3-1")?.chainId, 1);
  assert.equal(getProviderDeployment("not-a-deployment"), undefined);
});

function mockRpc(responses) {
  let id = 0;
  return new ReadOnlyRpcClient({
    url: "https://rpc.example.invalid",
    fetchImpl: async (_url, init) => {
      const request = JSON.parse(init.body);
      id += 1;
      assert.equal(request.id, id);
      const result = responses[request.method];
      return { ok: true, json: async () => ({ jsonrpc: "2.0", id: request.id, result }) };
    }
  });
}

test("on-chain deployment verifier pins code lookup to observed block and labels code presence only", async () => {
  const deployment = getProviderDeployment("aave-v3-1");
  assert.ok(deployment);
  const rpc = mockRpc({ eth_chainId: "0x1", eth_blockNumber: "0x1234", eth_getCode: "0x60016000" });
  const result = await verifyProviderDeploymentCode(deployment, rpc);
  assert.equal(result.status, "code_present");
  assert.equal(result.blockNumber, 0x1234n);
  assert.equal(result.codeBytes, 4);
  assert.equal(result.executionEligible, false);
});

test("on-chain verifier fails closed on chain mismatch and empty code", async () => {
  const deployment = getProviderDeployment("aave-v3-1");
  assert.ok(deployment);
  const mismatch = await verifyProviderDeploymentCode(deployment, mockRpc({
    eth_chainId: "0xa4b1", eth_blockNumber: "0x100", eth_getCode: "0x6000"
  }));
  assert.equal(mismatch.status, "chain_mismatch");
  const empty = await verifyProviderDeploymentCode(deployment, mockRpc({
    eth_chainId: "0x1", eth_blockNumber: "0x101", eth_getCode: "0x"
  }));
  assert.equal(empty.status, "no_code");
});
