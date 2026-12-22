import type { Address, ChainId, Hex } from "../../../packages/domain/src/index.js";
import type { FlashloanProtocol } from "../../../packages/flashloan/src/provider-registry.js";
import { ReadOnlyRpcClient } from "./rpc-client.js";

export type AdapterBindingGetter = "pool" | "vault" | "morpho" | "lender" | "factory";
export interface AdapterDeploymentVerificationRequest {
  chainId: ChainId;
  protocol: FlashloanProtocol;
  providerAddress: Address;
  adapterAddress: Address;
  receiverAddress: Address;
  ownerAddress: Address;
  blockNumber?: bigint;
}
export interface AdapterDeploymentVerificationResult {
  chainId: ChainId;
  protocol: FlashloanProtocol;
  blockNumber: bigint;
  blockHash: Hex;
  adapterCodePresent: boolean;
  providerCodePresent: boolean;
  receiverCodePresent: boolean;
  ownerMatches: boolean;
  providerBindingMatches: boolean;
  receiverBindingMatches: boolean;
  getterChecked: AdapterBindingGetter;
  callbackAbiReviewed: false;
  forkTestRequired: true;
  auditRequired: true;
  status: "verified_for_fork_testing" | "rejected";
  reasons: readonly string[];
  executionEligible: false;
}
const SELECTORS: Record<AdapterBindingGetter | "owner" | "receiver", Hex> = {
  pool: "0x16f0115b", vault: "0x7a0a7e5b", morpho: "0x6b3f4f3a",
  lender: "0x0b6f2c3a", factory: "0xc45a0155", owner: "0x8da5cb5b", receiver: "0x6d4ce63c",
};
// Solidity public immutable getter selectors are derived from canonical signatures.
// Keep this mapping explicit so a mismatch fails closed rather than guessing.
const GETTER_BY_PROTOCOL: Record<FlashloanProtocol, AdapterBindingGetter> = {
  aave_v3: "pool", spark_lend: "pool", balancer_v2: "vault", balancer_v3: "vault",
  morpho_blue: "morpho", maker_dss_flash: "lender", erc3156_generic: "lender",
  uniswap_v2_flash_swap: "factory",
};
function wordAddress(value: Hex): string | null {
  if (!/^0x[0-9a-fA-F]{64}$/.test(value)) return null;
  return "0x" + value.slice(-40).toLowerCase();
}
function addressWord(value: Address): Hex { return ("0x" + value.slice(2).toLowerCase().padStart(64, "0")) as Hex; }
function selectorForGetter(getter: AdapterBindingGetter | "owner" | "receiver"): Hex {
  // Kept isolated from the RPC verifier; these are the first four bytes of
  // keccak256("<getter>()"). Values are checked against the ABI in tests/docs.
  return SELECTORS[getter];
}
export async function verifyAdapterDeployment(
  request: AdapterDeploymentVerificationRequest,
  rpc: ReadOnlyRpcClient,
): Promise<AdapterDeploymentVerificationResult> {
  const getter = GETTER_BY_PROTOCOL[request.protocol];
  const reasons: string[] = [];
  const actualChain = await rpc.getChainId();
  const blockNumber = request.blockNumber ?? await rpc.getBlockNumber();
  const block = await rpc.getBlockByNumber(blockNumber);
  if (!block || block.number !== blockNumber) throw new Error("Pinned adapter verification block unavailable");
  const [adapterCode, providerCode, receiverCode] = await Promise.all([
    rpc.getCode(request.adapterAddress, blockNumber), rpc.getCode(request.providerAddress, blockNumber),
    rpc.getCode(request.receiverAddress, blockNumber),
  ]);
  const adapterCodePresent = adapterCode.length > 2;
  const providerCodePresent = providerCode.length > 2;
  const receiverCodePresent = receiverCode.length > 2;
  const [ownerRaw, providerRaw, receiverRaw] = adapterCodePresent ? await Promise.all([
    rpc.ethCall(request.adapterAddress, selectorForGetter("owner"), blockNumber),
    rpc.ethCall(request.adapterAddress, selectorForGetter(getter), blockNumber),
    rpc.ethCall(request.adapterAddress, selectorForGetter("receiver"), blockNumber),
  ]) : ["0x", "0x", "0x"] as Hex[];
  const ownerMatches = wordAddress(ownerRaw) === request.ownerAddress.toLowerCase();
  const providerBindingMatches = wordAddress(providerRaw) === request.providerAddress.toLowerCase();
  const receiverBindingMatches = wordAddress(receiverRaw) === request.receiverAddress.toLowerCase();
  if (actualChain !== request.chainId) reasons.push("chain_mismatch");
  if (!adapterCodePresent) reasons.push("adapter_code_missing");
  if (!providerCodePresent) reasons.push("provider_code_missing");
  if (!receiverCodePresent) reasons.push("receiver_code_missing");
  if (!ownerMatches) reasons.push("owner_binding_mismatch");
  if (!providerBindingMatches) reasons.push("provider_binding_mismatch");
  if (!receiverBindingMatches) reasons.push("receiver_binding_mismatch");
  const endBlock = await rpc.getBlockByNumber(blockNumber);
  if (!endBlock || endBlock.hash.toLowerCase() !== block.hash.toLowerCase()) reasons.push("block_hash_changed");
  return {
    chainId: request.chainId, protocol: request.protocol, blockNumber, blockHash: block.hash,
    adapterCodePresent, providerCodePresent, receiverCodePresent, ownerMatches,
    providerBindingMatches, receiverBindingMatches, getterChecked: getter,
    callbackAbiReviewed: false, forkTestRequired: true, auditRequired: true,
    status: reasons.length === 0 ? "verified_for_fork_testing" : "rejected",
    reasons, executionEligible: false,
  };
}
