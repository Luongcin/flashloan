import test from "node:test";
import assert from "node:assert/strict";
import { getProviderDeployment } from "../dist/services/scanner/src/provider-deployments.js";
import { ReadOnlyRpcClient } from "../dist/services/scanner/src/rpc-client.js";
import { readCustodyLiquidity } from "../dist/services/scanner/src/provider-liquidity.js";

const ASSET = "0x00000000000000000000000000000000000000a1";

function rpcFor(chainId, balance = 123456n, tokenCode = "0x60016000") {
  let id = 0;
  return new ReadOnlyRpcClient({
    url: "https://rpc.example.invalid",
    fetchImpl: async (_url, init) => {
      const req = JSON.parse(init.body);
      id++;
      let result;
      if (req.method === "eth_blockNumber") result = "0x500";
      else if (req.method === "eth_chainId") result = `0x${chainId.toString(16)}`;
      else if (req.method === "eth_getCode") result = tokenCode;
      else if (req.method === "eth_call") {
        assert.equal(req.params[0].data, `0x70a08231${"".padStart(0, "0")}${req.params[0].data.slice(10)}`);
        result = `0x${balance.toString(16).padStart(64, "0")}`;
      } else throw new Error(`unexpected method ${req.method}`);
      return { ok: true, json: async () => ({ jsonrpc: "2.0", id: req.id, result }) };
    }
  });
}

test("reads Morpho Blue token balance at a pinned block using live eth_call", async () => {
  const deployment = getProviderDeployment("morpho-blue-1");
  assert.ok(deployment);
  const result = await readCustodyLiquidity(deployment, ASSET, rpcFor(1, 987654321n));
  assert.equal(result.rawBalance, 987654321n);
  assert.equal(result.blockNumber, 0x500n);
  assert.equal(result.status, "observed");
  assert.equal(result.executionEligible, false);
});

test("supports Balancer V2 and V3 custody balance reads", async () => {
  for (const id of ["balancer-v2-1", "balancer-v3-1"]) {
    const deployment = getProviderDeployment(id);
    assert.ok(deployment);
    const result = await readCustodyLiquidity(deployment, ASSET, rpcFor(1, 42n));
    assert.equal(result.rawBalance, 42n);
  }
});

test("does not apply custody-balance model to Aave or Spark reserve accounting", async () => {
  const deployment = getProviderDeployment("aave-v3-1");
  assert.ok(deployment);
  const result = await readCustodyLiquidity(deployment, ASSET, rpcFor(1));
  assert.equal(result.status, "unsupported_custody_model");
  assert.equal(result.rawBalance, 0n);
});

test("rejects chain mismatch and tokens with no bytecode", async () => {
  const deployment = getProviderDeployment("morpho-blue-1");
  assert.ok(deployment);
  await assert.rejects(readCustodyLiquidity(deployment, ASSET, rpcFor(42161)), /chain/);
  await assert.rejects(readCustodyLiquidity(deployment, ASSET, rpcFor(1, 0n, "0x")), /no contract code/);
});
