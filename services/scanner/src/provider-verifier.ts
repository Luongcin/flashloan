import type { ChainId } from "../../../packages/domain/src/index.js";
import type { ProviderDeploymentRecord } from "./provider-deployments.js";
import { ReadOnlyRpcClient } from "./rpc-client.js";

export interface ProviderDeploymentCheck {
  deploymentId: string;
  chainId: ChainId;
  address: string;
  blockNumber: bigint;
  codeBytes: number;
  status: "code_present" | "no_code" | "chain_mismatch";
  executionEligible: false;
}

/**
 * Read-only first-pass check. A non-empty bytecode result proves only that code
 * exists at this address on this chain; it does not prove source equivalence,
 * proxy implementation, protocol state, supported assets, or available liquidity.
 */
export async function verifyProviderDeploymentCode(
  deployment: ProviderDeploymentRecord,
  rpc: ReadOnlyRpcClient,
): Promise<ProviderDeploymentCheck> {
  const actualChainId = await rpc.getChainId();
  const blockNumber = await rpc.getBlockNumber();
  if (actualChainId !== deployment.chainId) {
    return {
      deploymentId: deployment.id,
      chainId: deployment.chainId,
      address: deployment.address,
      blockNumber,
      codeBytes: 0,
      status: "chain_mismatch",
      executionEligible: false,
    };
  }
  const code = await rpc.getCode(deployment.address, blockNumber);
  const codeBytes = (code.length - 2) / 2;
  return {
    deploymentId: deployment.id,
    chainId: deployment.chainId,
    address: deployment.address,
    blockNumber,
    codeBytes,
    status: codeBytes > 0 ? "code_present" : "no_code",
    executionEligible: false,
  };
}
