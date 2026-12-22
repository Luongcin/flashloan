import test from "node:test";
import assert from "node:assert/strict";
import {
  loadProviderSelectionFromControlPlane,
  filterProvidersBySelection
} from "../dist/services/scanner/src/provider-selection.js";

const TOKEN = "s".repeat(48);
const baseUrl = "http://127.0.0.1:4173";

test("loads saved provider selection from the token-protected control plane", async () => {
  let requested;
  const selection = await loadProviderSelectionFromControlPlane({
    baseUrl,
    token: TOKEN,
    fetchImpl: async (url, init) => {
      requested = { url: String(url), authorization: init.headers.authorization };
      return { ok: true, json: async () => ({ mode: "manual", selectedIds: ["aave_v3", "morpho_blue"] }) };
    }
  });
  assert.deepEqual(requested, {
    url: "http://127.0.0.1:4173/internal/providers/selection",
    authorization: `Bearer ${TOKEN}`
  });
  assert.deepEqual(selection.protocols, ["aave_v3", "morpho_blue"]);
});

test("filters configured chain providers by selected website protocols", () => {
  const selection = {
    mode: "manual",
    selectedIds: ["aave_v3", "morpho_blue"],
    protocols: ["aave_v3", "morpho_blue"]
  };
  const providers = [
    { id: "aave-eth", protocol: "aave_v3" },
    { id: "balancer-eth", protocol: "balancer_v2" },
    { id: "morpho-eth", protocol: "morpho_blue" }
  ];
  assert.deepEqual(filterProvidersBySelection(providers, selection).map(p => p.id), ["aave-eth", "morpho-eth"]);
});

test("rejects empty manual selection, unknown IDs, duplicate IDs and weak tokens", async () => {
  const stub = async () => ({ ok: true, json: async () => ({ mode: "manual", selectedIds: [] }) });
  await assert.rejects(loadProviderSelectionFromControlPlane({ baseUrl, token: TOKEN, fetchImpl: stub }), /cannot be empty/);
  await assert.rejects(loadProviderSelectionFromControlPlane({
    baseUrl, token: TOKEN, fetchImpl: async () => ({ ok: true, json: async () => ({ mode: "auto", selectedIds: ["unknown"] }) })
  }), /Unknown provider/);
  await assert.rejects(loadProviderSelectionFromControlPlane({
    baseUrl, token: TOKEN, fetchImpl: async () => ({ ok: true, json: async () => ({ mode: "auto", selectedIds: ["aave_v3", "aave_v3"] }) })
  }), /Duplicate/);
  await assert.rejects(loadProviderSelectionFromControlPlane({ baseUrl, token: "weak" }), /32 characters/);
});

test("requires HTTPS for non-loopback control-plane endpoints", async () => {
  await assert.rejects(loadProviderSelectionFromControlPlane({
    baseUrl: "http://control.example.com", token: TOKEN, fetchImpl: async () => { throw new Error("should not fetch"); }
  }), /HTTPS/);
});
