import type { Address, ChainId } from "../../../packages/domain/src/index.js";
import type { FlashloanProtocol } from "../../../packages/flashloan/src/provider-registry.js";
import type { LiveProviderQuote } from "./provider-quotes.js";
import type { V2RouterPoolVerification } from "./v2-router-registry.js";

export type ProviderCallbackFamily =
  | "aave_execute_operation"
  | "balancer_receive_flash_loan"
  | "balancer_v3_unlock_callback"
  | "morpho_on_flash_loan"
  | "erc3156_on_flash_loan"
  | "uniswap_v2_call";

export interface ProviderAdapterCapability {
  readonly id: string;
  readonly protocol: FlashloanProtocol;
  readonly chainId: ChainId;
  readonly providerAddress: Address;
  /** The provider's real callback ABI which this adapter translates. */
  readonly providerCallback: ProviderCallbackFamily;
  /** The normalized callback consumed by FlashloanReceiverBase. */
  readonly receiverCallback: "normalized_on_flashloan";
  readonly implementationPath: string;
  readonly status: "implemented_and_tested" | "planned" | "unverified";
  readonly executionEligible: false;
}

export interface ProviderRouterCompatibilityRequest {
  readonly protocol: FlashloanProtocol;
  readonly chainId: ChainId;
  readonly providerAddress: Address;
  readonly asset: Address;
  readonly amount: bigint;
  readonly quote: LiveProviderQuote;
  readonly routerVerifications: readonly V2RouterPoolVerification[];
  readonly adapter?: ProviderAdapterCapability;
}

export interface ProviderRouterCompatibilityResult {
  readonly compatible: boolean;
  readonly reasonCodes: readonly string[];
  readonly providerCallback: ProviderCallbackFamily | null;
  readonly receiverCallback: "normalized_on_flashloan";
  readonly adapterId: string | null;
  readonly chainId: ChainId;
  readonly blockNumber: bigint;
  readonly blockHash: `0x${string}`;
  readonly executionEligible: false;
}

const CALLBACK_BY_PROTOCOL: Partial<Record<FlashloanProtocol, ProviderCallbackFamily>> = {
  aave_v3: "aave_execute_operation",
  spark_lend: "aave_execute_operation",
  balancer_v2: "balancer_receive_flash_loan",
  balancer_v3: "balancer_v3_unlock_callback",
  morpho_blue: "morpho_on_flash_loan",
  maker_dss_flash: "erc3156_on_flash_loan",
  erc3156_generic: "erc3156_on_flash_loan",
  uniswap_v2_flash_swap: "uniswap_v2_call",
};

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Fail-closed compatibility gate. A market quote and router proof do not imply
 * that a receiver can speak the lender's callback ABI. Only an explicitly
 * implemented, tested protocol adapter can bridge that ABI to the normalized
 * FlashloanReceiverBase callback.
 */
export function assessProviderRouterCompatibility(
  request: ProviderRouterCompatibilityRequest,
): ProviderRouterCompatibilityResult {
  const reasons: string[] = [];
  const callback = CALLBACK_BY_PROTOCOL[request.protocol] ?? null;
  const quote = request.quote;
  const first = request.routerVerifications[0];

  if (!callback) reasons.push("PROVIDER_CALLBACK_FAMILY_UNKNOWN");
  if (quote.protocol !== request.protocol) reasons.push("QUOTE_PROVIDER_MISMATCH");
  if (quote.chainId !== request.chainId) reasons.push("PROVIDER_CHAIN_MISMATCH");
  if (!same(quote.asset, request.asset)) reasons.push("PROVIDER_ASSET_MISMATCH");
  if (quote.amount !== request.amount || request.amount <= 0n) reasons.push("PROVIDER_AMOUNT_MISMATCH");
  if (!same(quote.liquidityHolder, request.providerAddress) &&
      request.protocol !== "aave_v3" && request.protocol !== "spark_lend") {
    reasons.push("PROVIDER_ADDRESS_MISMATCH");
  }
  if (quote.executionEligible !== false || quote.source !== "pinned_block_eth_call") {
    reasons.push("PROVIDER_QUOTE_NOT_READ_ONLY_VERIFIED");
  }
  if (request.routerVerifications.length === 0) reasons.push("ROUTER_EVIDENCE_MISSING");
  if (first) {
    for (const evidence of request.routerVerifications) {
      if (evidence.chainId !== request.chainId) reasons.push("ROUTER_CHAIN_MISMATCH");
      if (evidence.blockNumber !== quote.blockNumber ||
          !same(evidence.blockHash, quote.blockHash)) reasons.push("PROVIDER_ROUTER_BLOCK_MISMATCH");
      if (evidence.executionEligible !== false || !evidence.routerHasCode || !evidence.factoryHasCode || !evidence.poolHasCode || !evidence.routerFactoryMatches || !evidence.factoryPairMatches) {
        reasons.push("ROUTER_EVIDENCE_INVALID");
      }
    }
  }

  const adapter = request.adapter;
  if (!adapter) {
    reasons.push("PROVIDER_ADAPTER_NOT_IMPLEMENTED");
  } else {
    if (adapter.protocol !== request.protocol || adapter.chainId !== request.chainId ||
        !same(adapter.providerAddress, request.providerAddress)) reasons.push("ADAPTER_PROVIDER_MISMATCH");
    if (adapter.providerCallback !== callback) reasons.push("ADAPTER_CALLBACK_FAMILY_MISMATCH");
    if (adapter.receiverCallback !== "normalized_on_flashloan") reasons.push("ADAPTER_RECEIVER_CALLBACK_MISMATCH");
    if (adapter.status !== "implemented_and_tested") reasons.push("ADAPTER_NOT_IMPLEMENTED_AND_TESTED");
    if (!adapter.implementationPath.trim()) reasons.push("ADAPTER_IMPLEMENTATION_PATH_MISSING");
    if (adapter.executionEligible !== false) reasons.push("ADAPTER_EXECUTION_FLAG_INVALID");
  }

  return {
    compatible: reasons.length === 0,
    reasonCodes: [...new Set(reasons)],
    providerCallback: callback,
    receiverCallback: "normalized_on_flashloan",
    adapterId: adapter?.id ?? null,
    chainId: request.chainId,
    blockNumber: quote.blockNumber,
    blockHash: quote.blockHash,
    executionEligible: false,
  };
}

export const PROVIDER_CALLBACK_FAMILIES: Readonly<Record<string, ProviderCallbackFamily>> =
  Object.freeze({ ...CALLBACK_BY_PROTOCOL });
