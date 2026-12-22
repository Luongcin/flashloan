import type { Address } from "../../../packages/domain/src/index.js";
import type { ProviderDeploymentRecord } from "./provider-deployments.js";
import { ReadOnlyRpcClient } from "./rpc-client.js";

const SELECTOR = {
  getPool: "0x026b1d5f",
  flashLoanPremiumTotal: "0x074b2e43",
  getReserveData: "0x35ea6a75",
  balanceOf: "0x70a08231",
  balancerV2FlashFee: "0xd877845c",
  erc3156MaxFlashLoan: "0x613255ab",
  erc3156FlashFee: "0xd9d98ce4",
  makerDai: "0xf4b9fa75",
  makerVat: "0x36569e77",
  vatLive: "0x957aa58c",
  uniswapV2GetPair: "0xe6a43905",
  uniswapV2Token0: "0x0dfe1681",
  uniswapV2Token1: "0xd21220a7",
  uniswapV2GetReserves: "0x0902f1ac",
} as const;

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
type Hex = `0x${string}`;

function word(value: bigint): string {
  return value.toString(16).padStart(64, "0");
}
function addressWord(address: Address): string {
  if (!ADDRESS_RE.test(address)) throw new TypeError("Invalid address");
  return address.slice(2).toLowerCase().padStart(64, "0");
}
function decodeUint(data: Hex): bigint {
  if (!/^0x[0-9a-fA-F]{64,}$/.test(data)) throw new Error("Malformed uint256 ABI response");
  return BigInt(`0x${data.slice(2, 66)}`);
}
function decodeAddressWord(data: Hex, index = 0): Address {
  const start = 2 + index * 64;
  const chunk = data.slice(start, start + 64);
  if (chunk.length !== 64 || !/^0{24}[0-9a-fA-F]{40}$/.test(chunk)) throw new Error("Malformed address ABI response");
  return `0x${chunk.slice(24)}` as Address;
}
function decodeWordAt(data: Hex, index: number): bigint {
  const start = 2 + index * 64;
  const chunk = data.slice(start, start + 64);
  if (chunk.length !== 64 || !/^[0-9a-fA-F]{64}$/.test(chunk)) throw new Error("Malformed tuple ABI response");
  return BigInt(`0x${chunk}`);
}
async function tokenBalance(rpc: ReadOnlyRpcClient, token: Address, holder: Address, block: bigint): Promise<bigint> {
  const code = await rpc.getCode(token, block);
  if (code === "0x") throw new Error("Asset has no bytecode at pinned block");
  const result = await rpc.ethCall(token, `${SELECTOR.balanceOf}${addressWord(holder)}` as Hex, block);
  return decodeUint(result);
}

export interface LiveProviderQuote {
  deploymentId: string;
  chainId: number;
  protocol: string;
  asset: Address;
  amount: bigint;
  blockNumber: bigint;
  blockHash: Hex;
  liquidity: bigint;
  feeAmount: bigint | null;
  feeModel: "pool_premium_bps" | "balancer_v2_1e18" | "zero_fee_protocol" | "erc3156_lender_quote";
  reserveActive?: boolean;
  reservePaused?: boolean;
  flashLoanEnabled?: boolean;
  resolvedPool?: Address;
  liquidityHolder: Address;
  source: "pinned_block_eth_call";
  executionEligible: false;
  providerLive?: boolean;
}

/** Reads Aave/Spark reserve flags, current premium, aToken and underlying aToken balance at one block. */
async function quoteAaveFamily(
  deployment: ProviderDeploymentRecord, asset: Address, amount: bigint,
  rpc: ReadOnlyRpcClient, block: bigint,
): Promise<LiveProviderQuote> {
  const blockInfo = await rpc.getBlockByNumber(block);
  if (!blockInfo) throw new Error("Pinned provider block is unavailable");
  const providerCode = await rpc.getCode(deployment.address, block);
  if (providerCode === "0x") throw new Error("PoolAddressesProvider has no bytecode");
  const poolResult = await rpc.ethCall(deployment.address, SELECTOR.getPool, block);
  const pool = decodeAddressWord(poolResult);
  if (pool === "0x0000000000000000000000000000000000000000") throw new Error("PoolAddressesProvider returned zero Pool");
  if (await rpc.getCode(pool, block) === "0x") throw new Error("Resolved Pool has no bytecode");
  const [premiumResult, reserveResult] = await Promise.all([
    rpc.ethCall(pool, SELECTOR.flashLoanPremiumTotal, block),
    rpc.ethCall(pool, `${SELECTOR.getReserveData}${addressWord(asset)}` as Hex, block),
  ]);
  const premiumBps = decodeUint(premiumResult);
  if (reserveResult.length < 2 + 15 * 64) throw new Error("Malformed Pool.getReserveData tuple");
  const configuration = decodeWordAt(reserveResult, 0);
  const aToken = decodeAddressWord(reserveResult, 8);
  const active = (configuration & (1n << 56n)) !== 0n;
  const paused = (configuration & (1n << 60n)) !== 0n;
  const flashLoanEnabled = (configuration & (1n << 63n)) !== 0n;
  if (aToken === "0x0000000000000000000000000000000000000000") {
    throw new Error("Asset is not listed in this lending reserve");
  }
  const liquidity = await tokenBalance(rpc, asset, aToken, block);
  return {
    deploymentId: deployment.id, chainId: deployment.chainId, protocol: deployment.protocol,
    asset, amount, blockNumber: block, blockHash: blockInfo.hash, liquidity,
    feeAmount: (amount * premiumBps + 5_000n) / 10_000n, feeModel: "pool_premium_bps",
    reserveActive: active, reservePaused: paused, flashLoanEnabled,
    resolvedPool: pool, liquidityHolder: aToken,
    source: "pinned_block_eth_call", executionEligible: false,
  };
}

/** Live quote/capacity read for a specific ERC-3156 lender, not a generic registry singleton. */
async function quoteErc3156AtBlock(
  lender: Address, chainId: number, asset: Address, amount: bigint,
  rpc: ReadOnlyRpcClient, block: bigint, protocol: "erc3156_generic" | "maker_dss_flash",
): Promise<LiveProviderQuote> {
  const blockInfo = await rpc.getBlockByNumber(block);
  if (!blockInfo) throw new Error("Pinned lender block is unavailable");
  const [maxResult, feeResult] = await Promise.all([
    rpc.ethCall(lender, `${SELECTOR.erc3156MaxFlashLoan}${addressWord(asset)}` as Hex, block),
    rpc.ethCall(lender, `${SELECTOR.erc3156FlashFee}${addressWord(asset)}${word(amount)}` as Hex, block),
  ]);
  const max = decodeUint(maxResult);
  const fee = decodeUint(feeResult);
  if (max < amount) throw new Error("Lender capacity is below requested amount");
  return {
    deploymentId: `${protocol}-${chainId}-${lender.toLowerCase()}`, chainId,
    protocol, asset, amount, blockNumber: block,
    liquidity: max, blockHash: blockInfo.hash, feeAmount: fee, feeModel: "erc3156_lender_quote",
    liquidityHolder: lender, source: "pinned_block_eth_call", executionEligible: false,
  };
}

/** Live quote for a concrete ERC-3156 lender, not a generic registry singleton. */
export async function quoteErc3156Lender(
  lender: Address, chainId: number, asset: Address, amount: bigint, rpc: ReadOnlyRpcClient,
  pinnedBlock?: bigint,
): Promise<LiveProviderQuote> {
  if (!ADDRESS_RE.test(lender) || !ADDRESS_RE.test(asset) || amount <= 0n) throw new TypeError("Invalid ERC-3156 quote request");
  const block = pinnedBlock ?? await rpc.getBlockNumber();
  if (await rpc.getChainId() !== chainId) throw new Error("RPC chain does not match ERC-3156 lender chain");
  if (await rpc.getCode(lender, block) === "0x") throw new Error("ERC-3156 lender has no bytecode");
  return quoteErc3156AtBlock(lender, chainId, asset, amount, rpc, block, "erc3156_generic");
}

/** Maker DssFlash adds DAI-only and Vat-live checks on top of its ERC-3156 interface. */
export async function quoteMakerDssFlash(
  deployment: ProviderDeploymentRecord, asset: Address, amount: bigint, rpc: ReadOnlyRpcClient,
  pinnedBlock?: bigint,
): Promise<LiveProviderQuote> {
  if (deployment.protocol !== "maker_dss_flash" || amount <= 0n || !ADDRESS_RE.test(asset)) {
    throw new TypeError("Invalid Maker DssFlash quote request");
  }
  const block = pinnedBlock ?? await rpc.getBlockNumber();
  if (await rpc.getChainId() !== deployment.chainId) throw new Error("RPC chain does not match Maker DssFlash deployment");
  if (await rpc.getCode(deployment.address, block) === "0x") throw new Error("Maker DssFlash has no bytecode");
  const [daiResult, vatResult] = await Promise.all([
    rpc.ethCall(deployment.address, SELECTOR.makerDai, block),
    rpc.ethCall(deployment.address, SELECTOR.makerVat, block),
  ]);
  const dai = decodeAddressWord(daiResult);
  const vat = decodeAddressWord(vatResult);
  if (asset.toLowerCase() !== dai.toLowerCase()) throw new Error("Maker DssFlash supports DAI only");
  if (await rpc.getCode(vat, block) === "0x") throw new Error("Maker Vat has no bytecode");
  const live = decodeUint(await rpc.ethCall(vat, SELECTOR.vatLive, block));
  if (live !== 1n) throw new Error("Maker Vat is caged; DssFlash is unavailable");
  const quote = await quoteErc3156AtBlock(deployment.address, deployment.chainId, asset, amount, rpc, block, "maker_dss_flash");
  return { ...quote, providerLive: true };
}

/** Resolve a concrete Uniswap V2 pair from an official factory at a pinned block. */
export async function resolveUniswapV2Pair(
  deployment: ProviderDeploymentRecord, tokenA: Address, tokenB: Address, rpc: ReadOnlyRpcClient,
): Promise<{ pair: Address; blockNumber: bigint; codeBytes: number; executionEligible: false }> {
  if (deployment.protocol !== "uniswap_v2_flash_swap" || !ADDRESS_RE.test(tokenA) || !ADDRESS_RE.test(tokenB) || tokenA.toLowerCase() === tokenB.toLowerCase()) {
    throw new TypeError("Invalid Uniswap V2 pair request");
  }
  const block = pinnedBlock ?? await rpc.getBlockNumber();
  if (await rpc.getChainId() !== deployment.chainId) throw new Error("RPC chain does not match Uniswap factory chain");
  if (await rpc.getCode(deployment.address, block) === "0x") throw new Error("Uniswap V2 factory has no bytecode");
  const result = await rpc.ethCall(deployment.address, `${SELECTOR.uniswapV2GetPair}${addressWord(tokenA)}${addressWord(tokenB)}` as Hex, block);
  const pair = decodeAddressWord(result);
  if (pair === "0x0000000000000000000000000000000000000000") throw new Error("Uniswap V2 pair does not exist");
  const code = await rpc.getCode(pair, block);
  return { pair, blockNumber: block, codeBytes: (code.length - 2) / 2, executionEligible: false };
}

/** Protocol-aware read-only quote for the currently supported deployments. */
export async function readLiveProviderQuote(
  deployment: ProviderDeploymentRecord, asset: Address, amount: bigint, rpc: ReadOnlyRpcClient,
  pinnedBlock?: bigint,
): Promise<LiveProviderQuote> {
  if (!ADDRESS_RE.test(asset) || amount <= 0n) throw new TypeError("Invalid provider quote request");
  const block = pinnedBlock ?? await rpc.getBlockNumber();
  if (await rpc.getChainId() !== deployment.chainId) throw new Error("RPC chain does not match provider deployment");
  if (deployment.protocol === "maker_dss_flash") {
    return quoteMakerDssFlash(deployment, asset, amount, rpc, pinnedBlock);
  }
  if (deployment.protocol === "aave_v3" || deployment.protocol === "spark_lend") {
    return quoteAaveFamily(deployment, asset, amount, rpc, block);
  }
  if (deployment.protocol === "morpho_blue" || deployment.protocol === "balancer_v2" || deployment.protocol === "balancer_v3") {
    if (await rpc.getCode(deployment.address, block) === "0x") throw new Error("Provider contract has no bytecode at pinned block");
    const blockInfo = await rpc.getBlockByNumber(block);
    if (!blockInfo) throw new Error("Pinned provider block is unavailable");
    const liquidity = await tokenBalance(rpc, asset, deployment.address, block);
    if (deployment.protocol === "balancer_v2") {
      const feeResult = await rpc.ethCall(deployment.address, SELECTOR.balancerV2FlashFee, block);
      const feePercentage = decodeUint(feeResult);
      return {
        deploymentId: deployment.id, chainId: deployment.chainId, protocol: deployment.protocol,
        asset, amount, blockNumber: block, blockHash: blockInfo.hash, liquidity,
        feeAmount: (amount * feePercentage + (10n ** 18n - 1n)) / (10n ** 18n), feeModel: "balancer_v2_1e18",
        liquidityHolder: deployment.address, source: "pinned_block_eth_call", executionEligible: false,
      };
    }
    return {
      deploymentId: deployment.id, chainId: deployment.chainId, protocol: deployment.protocol,
      asset, amount, blockNumber: block, blockHash: blockInfo.hash, liquidity, feeAmount: 0n,
      feeModel: "zero_fee_protocol", liquidityHolder: deployment.address,
      source: "pinned_block_eth_call", executionEligible: false,
    };
  }
  throw new Error(`No protocol-specific live quote reader is implemented for ${deployment.protocol}`);
}


export interface UniswapV2PairSnapshot {
  chainId: number;
  factory: Address;
  pair: Address;
  token0: Address;
  token1: Address;
  reserve0: bigint;
  reserve1: bigint;
  balance0: bigint;
  balance1: bigint;
  blockNumber: bigint;
  sameTokenRepaymentForAmount(amount: bigint): bigint;
  executionEligible: false;
}

/** Read pair token ordering, stored reserves and actual ERC-20 balances at the factory lookup block. */
export async function readUniswapV2PairSnapshot(
  deployment: ProviderDeploymentRecord,
  tokenA: Address,
  tokenB: Address,
  rpc: ReadOnlyRpcClient,
): Promise<UniswapV2PairSnapshot> {
  const resolved = await resolveUniswapV2Pair(deployment, tokenA, tokenB, rpc);
  const block = resolved.blockNumber;
  const [token0Result, token1Result, reservesResult] = await Promise.all([
    rpc.ethCall(resolved.pair, SELECTOR.uniswapV2Token0, block),
    rpc.ethCall(resolved.pair, SELECTOR.uniswapV2Token1, block),
    rpc.ethCall(resolved.pair, SELECTOR.uniswapV2GetReserves, block),
  ]);
  const token0 = decodeAddressWord(token0Result);
  const token1 = decodeAddressWord(token1Result);
  if (token0.toLowerCase() === token1.toLowerCase() ||
      ![tokenA.toLowerCase(), tokenB.toLowerCase()].includes(token0.toLowerCase()) ||
      ![tokenA.toLowerCase(), tokenB.toLowerCase()].includes(token1.toLowerCase())) {
    throw new Error("Uniswap V2 pair token ordering does not match requested assets");
  }
  if (reservesResult.length < 2 + 3 * 64) throw new Error("Malformed Uniswap V2 getReserves response");
  const reserve0 = decodeWordAt(reservesResult, 0);
  const reserve1 = decodeWordAt(reservesResult, 1);
  const [balance0, balance1] = await Promise.all([
    tokenBalance(rpc, token0, resolved.pair, block),
    tokenBalance(rpc, token1, resolved.pair, block),
  ]);
  return {
    chainId: deployment.chainId, factory: deployment.address, pair: resolved.pair,
    token0, token1, reserve0, reserve1, balance0, balance1, blockNumber: block,
    sameTokenRepaymentForAmount: (amount: bigint) => {
      if (amount <= 0n) throw new RangeError("Flash swap amount must be positive");
      return (amount * 1000n + 996n) / 997n;
    },
    executionEligible: false,
  };
}
