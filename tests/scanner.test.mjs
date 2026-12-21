import test from "node:test";
import assert from "node:assert/strict";
import { inspectScannerConfiguration } from "../dist/services/scanner/src/main.js";

test("scanner reports missing RPCs and keeps execution disabled", () => {
  const status = inspectScannerConfiguration({});
  assert.deepEqual(status.configuredChains, []);
  assert.equal(status.missingRpcChains.length, 7);
  assert.equal(status.executionEnabled, false);
});

test("scanner recognizes configured read-only RPC endpoints", () => {
  const status = inspectScannerConfiguration({
    ETHEREUM_RPC_URL: "https://rpc.example",
    BASE_RPC_URL: "https://base.example"
  });
  assert.deepEqual(status.configuredChains, [1, 8453]);
  assert.equal(status.executionEnabled, false);
});
