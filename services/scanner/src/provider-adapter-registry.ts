import type { ChainId } from "../../../packages/domain/src/index.js";
import type { FlashloanProtocol } from "../../../packages/flashloan/src/provider-registry.js";
import type { ProviderDeploymentRecord } from "./provider-deployments.js";
import { listProviderDeployments } from "./provider-deployments.js";
import { PROVIDER_CALLBACK_FAMILIES, type ProviderCallbackFamily } from "./provider-router-compatibility.js";

export type AdapterVerificationStatus = "mock_tested_only" | "deployment_required" | "operator_registration_required";

export interface ProviderAdapterDefinition {
  readonly protocol: FlashloanProtocol;
  readonly callbackFamily: ProviderCallbackFamily;
  readonly contractPath: string;
  readonly testPath: string;
  readonly verificationStatus: AdapterVerificationStatus;
  readonly supportsMultiAsset: false;
  readonly executionEligible: false;
}

export interface ProviderAdapterBinding {
  readonly deploymentId: string;
  readonly chainId: ChainId;
  readonly protocol: FlashloanProtocol;
  readonly providerAddress: ProviderDeploymentRecord["address"];
  readonly callbackFamily: ProviderCallbackFamily;
  readonly adapterContractPath: string;
  readonly verificationStatus: AdapterVerificationStatus;
  readonly deploymentVerified: boolean;
  readonly executionEligible: false;
}

export const PROVIDER_ADAPTER_DEFINITIONS: Readonly<Record<string, ProviderAdapterDefinition>> = Object.freeze({
  aave_v3: {
    protocol: "aave_v3", callbackFamily: PROVIDER_CALLBACK_FAMILIES.aave_v3!,
    contractPath: "contracts/src/adapters/AaveV3ProviderAdapter.sol",
    testPath: "contracts/test/AaveV3ProviderAdapter.t.sol",
    verificationStatus: "mock_tested_only", supportsMultiAsset: false, executionEligible: false,
  },
  balancer_v2: {
    protocol: "balancer_v2", callbackFamily: PROVIDER_CALLBACK_FAMILIES.balancer_v2!,
    contractPath: "contracts/src/adapters/BalancerV2ProviderAdapter.sol",
    testPath: "contracts/test/BalancerV2ProviderAdapter.t.sol",
    verificationStatus: "mock_tested_only", supportsMultiAsset: false, executionEligible: false,
  },
  balancer_v3: {
    protocol: "balancer_v3", callbackFamily: PROVIDER_CALLBACK_FAMILIES.balancer_v3!,
    contractPath: "contracts/src/adapters/BalancerV3ProviderAdapter.sol",
    testPath: "contracts/test/BalancerV3ProviderAdapter.t.sol",
    verificationStatus: "mock_tested_only", supportsMultiAsset: false, executionEligible: false,
  },
  morpho_blue: {
    protocol: "morpho_blue", callbackFamily: PROVIDER_CALLBACK_FAMILIES.morpho_blue!,
    contractPath: "contracts/src/adapters/MorphoBlueProviderAdapter.sol",
    testPath: "contracts/test/MorphoBlueProviderAdapter.t.sol",
    verificationStatus: "mock_tested_only", supportsMultiAsset: false, executionEligible: false,
  },
  spark_lend: {
    protocol: "spark_lend", callbackFamily: PROVIDER_CALLBACK_FAMILIES.spark_lend!,
    contractPath: "contracts/src/adapters/SparkLendProviderAdapter.sol",
    testPath: "contracts/test/SparkLendProviderAdapter.t.sol",
    verificationStatus: "mock_tested_only", supportsMultiAsset: false, executionEligible: false,
  },
  maker_dss_flash: {
    protocol: "maker_dss_flash", callbackFamily: PROVIDER_CALLBACK_FAMILIES.maker_dss_flash!,
    contractPath: "contracts/src/adapters/MakerDssFlashProviderAdapter.sol",
    testPath: "contracts/test/MakerDssFlashProviderAdapter.t.sol",
    verificationStatus: "mock_tested_only", supportsMultiAsset: false, executionEligible: false,
  },
  erc3156_generic: {
    protocol: "erc3156_generic", callbackFamily: PROVIDER_CALLBACK_FAMILIES.erc3156_generic!,
    contractPath: "contracts/src/adapters/ERC3156ProviderAdapter.sol",
    testPath: "contracts/test/ERC3156ProviderAdapter.t.sol",
    verificationStatus: "operator_registration_required", supportsMultiAsset: false, executionEligible: false,
  },
  uniswap_v2_flash_swap: {
    protocol: "uniswap_v2_flash_swap", callbackFamily: PROVIDER_CALLBACK_FAMILIES.uniswap_v2_flash_swap!,
    contractPath: "contracts/src/adapters/UniswapV2FlashSwapAdapter.sol",
    testPath: "contracts/test/UniswapV2FlashSwapAdapter.t.sol",
    verificationStatus: "mock_tested_only", supportsMultiAsset: false, executionEligible: false,
  },
});

export function getProviderAdapterDefinition(protocol: FlashloanProtocol): ProviderAdapterDefinition | undefined {
  return PROVIDER_ADAPTER_DEFINITIONS[protocol];
}

/**
 * Join official provider deployment metadata to its protocol adapter definition.
 * This is a source-code capability map, not proof an adapter has been deployed.
 */
export function listProviderAdapterBindings(chainId?: ChainId): readonly ProviderAdapterBinding[] {
  return listProviderDeployments(chainId).flatMap((deployment) => {
    const definition = getProviderAdapterDefinition(deployment.protocol);
    if (!definition) return [];
    return [{
      deploymentId: deployment.id,
      chainId: deployment.chainId,
      protocol: deployment.protocol,
      providerAddress: deployment.address,
      callbackFamily: definition.callbackFamily,
      adapterContractPath: definition.contractPath,
      verificationStatus: definition.verificationStatus,
      deploymentVerified: false,
      executionEligible: false,
    }];
  });
}

/** Generic ERC-3156 lenders must be registered by concrete address by the operator. */
export function createOperatorErc3156Binding(args: {
  chainId: ChainId;
  lenderAddress: ProviderDeploymentRecord["address"];
  sourceUrl: string;
  sourceCheckedAt: string;
}): ProviderAdapterBinding {
  if (!/^0x[0-9a-fA-F]{40}$/.test(args.lenderAddress) || /^0x0{40}$/i.test(args.lenderAddress)) {
    throw new TypeError("A concrete non-zero ERC-3156 lender address is required");
  }
  if (!/^https:\/\//.test(args.sourceUrl) || !Number.isFinite(Date.parse(args.sourceCheckedAt))) {
    throw new TypeError("An HTTPS source and valid source-check date are required");
  }
  const definition = PROVIDER_ADAPTER_DEFINITIONS.erc3156_generic!;
  return {
    deploymentId: `erc3156-${args.chainId}-${args.lenderAddress.toLowerCase()}`,
    chainId: args.chainId,
    protocol: "erc3156_generic",
    providerAddress: args.lenderAddress,
    callbackFamily: definition.callbackFamily,
    adapterContractPath: definition.contractPath,
    verificationStatus: "operator_registration_required",
    deploymentVerified: false,
    executionEligible: false,
  };
}
