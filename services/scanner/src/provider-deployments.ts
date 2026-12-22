import type { Address, ChainId } from "../../../packages/domain/src/index.js";
import type { FlashloanProtocol } from "../../../packages/flashloan/src/provider-registry.js";

export type ProviderDeploymentKind = "addresses_provider" | "vault" | "protocol_core" | "factory" | "lender";
export interface ProviderDeploymentRecord {
  readonly id: string;
  readonly chainId: ChainId;
  readonly protocol: FlashloanProtocol;
  readonly kind: ProviderDeploymentKind;
  readonly address: Address;
  readonly sourceUrl: string;
  readonly sourceCheckedAt: string;
  /** Address is published by the official protocol registry; RPC bytecode is checked separately. */
  readonly status: "official_registry_address";
  readonly executionEligible: false;
}

const AAVE_BOOK = "https://github.com/aave-dao/aave-address-book";
const BALANCER_BOOK = "https://github.com/balancer/balancer-deployments";
const MORPHO_BOOK = "https://docs.morpho.org/developers/contracts/addresses/";
const UNISWAP_BOOK = "https://developers.uniswap.org/docs/protocols/v2/deployments";\nconst MAKER_BOOK = "https://github.com/sky-ecosystem/spells-mainnet/blob/master/src/test/addresses_mainnet.sol";
const SPARK_BOOK = "https://github.com/sparkdotfi/spark-address-registry/blob/master/src/SparkLend.sol";

function record(id: string, chainId: ChainId, protocol: FlashloanProtocol, kind: ProviderDeploymentKind, address: string, sourceUrl: string): ProviderDeploymentRecord {
  return { id, chainId, protocol, kind, address: address as Address, sourceUrl, sourceCheckedAt: "2026-12-22", status: "official_registry_address", executionEligible: false };
}

const rows: ProviderDeploymentRecord[] = [];
const add = (chainId: ChainId, protocol: FlashloanProtocol, kind: ProviderDeploymentKind, address: string, source: string, id: string) =>
  rows.push(record(id, chainId, protocol, kind, address, source));

const aave: readonly [ChainId, string, string][] = [
  [1, "0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e", "AaveV3Ethereum"],
  [42161, "0xa97684ead0e402dC232d5A977953DF7ECBaB3CDb", "AaveV3Arbitrum"],
  [8453, "0xe20fCBdBfFC4Dd138cE8b2E6FBb6CB49777ad64D", "AaveV3Base"],
  [56, "0xff75B6da14FfbbfD355Daf7a2731456b3562Ba6D", "AaveV3BNB"],
  [137, "0xa97684ead0e402dC232d5A977953DF7ECBaB3CDb", "AaveV3Polygon"],
  [10, "0xa97684ead0e402dC232d5A977953DF7ECBaB3CDb", "AaveV3Optimism"],
  [43114, "0xa97684ead0e402dC232d5A977953DF7ECBaB3CDb", "AaveV3Avalanche"],
];
for (const [chainId, address, module] of aave) add(chainId, "aave_v3", "addresses_provider", address, `${AAVE_BOOK}/blob/main/src/ts/${module}.ts`, `aave-v3-${chainId}`);

const balancerV2Chains: readonly ChainId[] = [1, 42161, 8453, 56, 137, 10, 43114];
for (const chainId of balancerV2Chains) {
  const file = chainId === 1 ? "mainnet" : chainId === 42161 ? "arbitrum" : chainId === 8453 ? "base" : chainId === 56 ? "bsc" : chainId === 137 ? "polygon" : chainId === 10 ? "optimism" : "avalanche";
  add(chainId, "balancer_v2", "vault", "0xBA12222222228d8Ba445958a75a0704d566BF2C8", `${BALANCER_BOOK}/blob/master/addresses/${file}.json`, `balancer-v2-${chainId}`);
}

const balancerV3Chains: readonly ChainId[] = [1, 42161, 8453, 10, 43114];
for (const chainId of balancerV3Chains) {
  const file = chainId === 1 ? "mainnet" : chainId === 42161 ? "arbitrum" : chainId === 8453 ? "base" : chainId === 10 ? "optimism" : "avalanche";
  add(chainId, "balancer_v3", "vault", "0xbA1333333333a1BA1108E8412f11850A5C319bA9", `${BALANCER_BOOK}/blob/master/addresses/${file}.json`, `balancer-v3-${chainId}`);
}

const morpho: readonly [ChainId, string][] = [
  [1, "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb"],
  [42161, "0x6c247b1F6182318877311737BaC0844bAa518F5e"],
  [8453, "0xBBBBBbbBBb9cC5e90e3b3Af64bdAF62C37EEFFCb"],
  [56, "0x01b0Bd309AA75547f7a37Ad7B1219A898E67a83a"],
  [137, "0x1bF0c2541F820E775182832f06c0B7Fc27A25f67"],
  [10, "0xce95AfbB8EA029495c66020883F87aaE8864AF92"],
  [43114, "0x895383274303AA19fe978AFB4Ac55C7f094f982C"],
];
for (const [chainId, address] of morpho) add(chainId, "morpho_blue", "protocol_core", address, MORPHO_BOOK, `morpho-blue-${chainId}`);

add(1, "spark_lend", "addresses_provider", "0x02C3eA4e34C0cBd694D2adFa2c690EECbC1793eE", SPARK_BOOK, "spark-lend-1");\nadd(1, "maker_dss_flash", "lender", "0x60744434d6339a6B27d73d9Eda62b6F66a0a04FA", MAKER_BOOK, "maker-dss-flash-1");

const uniswapV2Factories: readonly [ChainId, string][] = [
  [1, "0x5C69bEe701ef814a2B6a3EDD4B1652CB9cc5aA6f"],
  [42161, "0xf1D7CC64Fb4452F05c498126312eBE29f30Fbcf9"],
  [8453, "0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6"],
  [56, "0x8909Dc15e40173Ff4699343b6eB8132c65e18eC6"],
  [137, "0x9e5A52f57b3038F1B8EeE45F28b3C1967e22799C"],
  [10, "0x0c3c1c532F1e39EdF36BE9Fe0bE1410313E074Bf"],
  [43114, "0x9e5A52f57b3038F1B8EeE45F28b3C1967e22799C"],
];
for (const [chainId, address] of uniswapV2Factories) add(chainId, "uniswap_v2_flash_swap", "factory", address, UNISWAP_BOOK, `uniswap-v2-factory-${chainId}`);

export const PROVIDER_DEPLOYMENTS: readonly ProviderDeploymentRecord[] = Object.freeze(rows);

export function listProviderDeployments(chainId?: ChainId, protocol?: FlashloanProtocol): readonly ProviderDeploymentRecord[] {
  return PROVIDER_DEPLOYMENTS.filter((item) =>
    (chainId === undefined || item.chainId === chainId) &&
    (protocol === undefined || item.protocol === protocol)
  );
}

export function getProviderDeployment(id: string): ProviderDeploymentRecord | undefined {
  return PROVIDER_DEPLOYMENTS.find((item) => item.id === id);
}

/** Maker DssFlash and ERC-3156 are deliberately absent until a concrete lender address is independently sourced. */
export const PROVIDER_DEPLOYMENT_GAPS = Object.freeze([
  { protocol: "maker_dss_flash" as const, reason: "No deployment address admitted to this registry yet; verify exact DssFlash module and chain." },
  { protocol: "erc3156_generic" as const, reason: "ERC-3156 is an interface standard, not a single deployed lender. Register each lender address separately." },
]);
