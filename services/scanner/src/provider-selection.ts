import type { FlashloanProtocol } from "../../../packages/flashloan/src/provider-registry.js";

export const CONTROL_PANEL_PROVIDER_IDS = [
  "aave_v3",
  "balancer_v2",
  "balancer_v3",
  "morpho_blue",
  "spark_lend",
  "uniswap_v2_flash_swap",
  "maker_dss_flash",
  "erc3156_generic",
] as const;

export type ControlPanelProviderId = typeof CONTROL_PANEL_PROVIDER_IDS[number];
export type ProviderSelectionMode = "auto" | "manual";

export interface ProviderSelection {
  mode: ProviderSelectionMode;
  selectedIds: readonly ControlPanelProviderId[];
  protocols: readonly FlashloanProtocol[];
}

function parseSelection(value: unknown): ProviderSelection {
  if (!value || typeof value !== "object") throw new Error("Invalid provider selection payload");
  const input = value as { mode?: unknown; selectedIds?: unknown };
  if (input.mode !== "auto" && input.mode !== "manual") throw new Error("Invalid provider selection mode");
  if (!Array.isArray(input.selectedIds) || input.selectedIds.length > CONTROL_PANEL_PROVIDER_IDS.length) {
    throw new Error("Invalid provider selection IDs");
  }
  const ids: ControlPanelProviderId[] = [];
  const seen = new Set<string>();
  for (const id of input.selectedIds) {
    if (typeof id !== "string" || !CONTROL_PANEL_PROVIDER_IDS.includes(id as ControlPanelProviderId)) {
      throw new Error("Unknown provider selection ID");
    }
    if (seen.has(id)) throw new Error("Duplicate provider selection ID");
    seen.add(id);
    ids.push(id as ControlPanelProviderId);
  }
  if (input.mode === "manual" && ids.length === 0) throw new Error("Manual provider selection cannot be empty");
  return { mode: input.mode, selectedIds: ids, protocols: ids as readonly FlashloanProtocol[] };
}

/** Fetch only the non-secret provider preference from the authenticated control-plane service. */
export async function loadProviderSelectionFromControlPlane(args: {
  baseUrl: string;
  token: string;
  fetchImpl?: typeof fetch;
}): Promise<ProviderSelection> {
  if (args.token.length < 32) throw new Error("Scanner control token must contain at least 32 characters");
  const url = new URL("/internal/providers/selection", args.baseUrl);
  if (url.protocol !== "https:" && url.hostname !== "127.0.0.1" && url.hostname !== "localhost") {
    throw new Error("Control-plane URL must use HTTPS unless loopback");
  }
  const fetchImpl = args.fetchImpl ?? fetch;
  const response = await fetchImpl(url, {
    method: "GET",
    headers: { authorization: `Bearer ${args.token}`, accept: "application/json" },
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Control-plane provider selection failed: HTTP ${response.status}`);
  return parseSelection(await response.json());
}

/** Apply the website's explicit allow-list to protocol configurations before capability resolution. */
export function filterProvidersBySelection<T extends { protocol: FlashloanProtocol }>(
  providers: readonly T[],
  selection: ProviderSelection,
): T[] {
  const selected = new Set(selection.protocols);
  return providers.filter((provider) => selected.has(provider.protocol));
}
