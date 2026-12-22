import type { Address } from "../../../packages/domain/src/index.js";
import type { ProviderDeploymentRecord } from "./provider-deployments.js";
import { ReadOnlyRpcClient } from "./rpc-client.js";

export interface CustodyLiquiditySnapshot {
  deploymentId: string;
  chainId: number;
  providerAddress: Address;
  asset: Address;
  blockNumber: bigint;
  rawBalance: bigint;
  source: "erc20_balance_of_provider";
  status: "observed" | "unsupported_custody_model";
  executionEligible: false;
}

function encodeAddress(address: Address): string {
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) throw new TypeError("Invalid ERC-20 asset address");
  return address.slice(2).toLowerCase().padStart(64, "0");
}

/**
 * Reads custody balance for protocols whose flash-loan liquidity is held directly
 * by the canonical provider contract (Morpho Blue, Balancer V2/V3).
 * This is not an executable quote: asset enablement, fee, pause state, reserve
 * constraints, token transferability and same-block transaction simulation remain separate gates.
 */
export async function readCustodyLiquidity(
  deployment: ProviderDeploymentRecord,
  asset: Address,
  rpc: ReadOnlyRpcClient,
): Promise<CustodyLiquiditySnapshot> {
  if (!/^0x[0-9a-fA-F]{40}$/.test(asset)) throw new TypeError("Invalid ERC-20 asset address");
  const supported = deployment.protocol === "morpho_blue" ||
    deployment.protocol === "balancer_v2" ||
    deployment.protocol === "balancer_v3";
  const blockNumber = await rpc.getBlockNumber();
  if (!supported) {
    return {
      deploymentId: deployment.id, chainId: deployment.chainId,
      providerAddress: deployment.address, asset, blockNumber, rawBalance: 0n,
      source: "erc20_balance_of_provider", status: "unsupported_custody_model",
      executionEligible: false,
    };
  }
  const actualChainId = await rpc.getChainId();
  if (actualChainId !== deployment.chainId) throw new Error("RPC chain does not match provider deployment");
  const tokenCode = await rpc.getCode(asset, blockNumber);
  if (tokenCode === "0x") throw new Error("Asset address has no contract code at pinned block");
  const calldata = `0x70a08231${encodeAddress(deployment.address)}` as `0x${string}`;
  const result = await rpc.ethCall(asset, calldata, blockNumber);
  if (!/^0x[0-9a-fA-F]{64}$/.test(result)) throw new Error("Malformed ERC-20 balanceOf result");
  return {
    deploymentId: deployment.id, chainId: deployment.chainId,
    providerAddress: deployment.address, asset, blockNumber,
    rawBalance: BigInt(result), source: "erc20_balance_of_provider",
    status: "observed", executionEligible: false,
  };
}
