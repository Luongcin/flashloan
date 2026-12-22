import type { Address, ChainId, Hex } from "../../../packages/domain/src/index.js";
import type { MarketEdge } from "./market-graph.js";
import type { PoolFeeConfig } from "./profit-engine.js";
import { readPinnedGasQuote, type GasOracleQuote } from "./gas-oracle.js";
import { readOpStackL1DataFee, type L2DataFeeQuote } from "./l2-data-fee.js";
import { readArbitrumGasComponents, type ArbitrumGasComponentsQuote } from "./arbitrum-gas.js";
import { convertNativeGasCost, type GasCostConversion } from "./gas-cost-converter.js";
import { ReadOnlyRpcClient } from "./rpc-client.js";

export interface PinnedGasCostResult {
  gasQuote: GasOracleQuote;
  l2DataFeeQuote?: L2DataFeeQuote;
  arbitrumGasComponents?: ArbitrumGasComponentsQuote;
  conversion: GasCostConversion;
  executionEnabled: false;
}

/**
 * Complete read-only gas-cost path. OP Stack L1 data fee is queried only for
 * OP Mainnet/Base and only from exact strategy calldata; other chains do not
 * receive an invented L1 fee. Every component is bound to the same block.
 */
export async function readAndConvertPinnedGasCost(args: {
  chainId: ChainId;
  blockNumber: bigint;
  gasUsed: bigint;
  transactionCalldata?: Hex;
  transactionTo?: Address;
  wrappedNative: Address;
  wrappedNativeDecimals: number;
  startToken: Address;
  startTokenDecimals: number;
  conversionRoute: readonly MarketEdge[];
  poolFees: readonly PoolFeeConfig[];
  slippageBps: number;
  rpc: ReadOnlyRpcClient;
  now?: () => number;
}): Promise<PinnedGasCostResult> {
  if (args.chainId === 42161 && (!args.transactionTo || !args.transactionCalldata)) {
    throw new Error("EXACT_ARBITRUM_TRANSACTION_REQUIRED");
  }
  const gasQuote = await readPinnedGasQuote({
    chainId: args.chainId,
    blockNumber: args.blockNumber,
    rpc: args.rpc,
    ...(args.now ? { now: args.now } : {}),
  });
  let l2DataFeeQuote: L2DataFeeQuote | undefined;
  let arbitrumGasComponents: ArbitrumGasComponentsQuote | undefined;
  if (args.chainId === 42161) {
    if (!args.transactionTo || !args.transactionCalldata) throw new Error("EXACT_ARBITRUM_TRANSACTION_REQUIRED");
    arbitrumGasComponents = await readArbitrumGasComponents({
      chainId: args.chainId,
      blockNumber: args.blockNumber,
      transactionTo: args.transactionTo,
      transactionCalldata: args.transactionCalldata,
      rpc: args.rpc,
    });
    if (arbitrumGasComponents.blockHash.toLowerCase() !== gasQuote.blockHash.toLowerCase()) {
      throw new Error("GAS_AND_ARBITRUM_COMPONENTS_BLOCK_HASH_MISMATCH");
    }
  }
  if (args.chainId === 10 || args.chainId === 8453) {
    if (!args.transactionCalldata) throw new Error("EXACT_TRANSACTION_CALLDATA_REQUIRED_FOR_OP_STACK_FEE");
    l2DataFeeQuote = await readOpStackL1DataFee({
      chainId: args.chainId,
      blockNumber: args.blockNumber,
      transactionCalldata: args.transactionCalldata,
      rpc: args.rpc,
    });
    if (l2DataFeeQuote.blockHash.toLowerCase() !== gasQuote.blockHash.toLowerCase()) {
      throw new Error("GAS_AND_L2_DATA_FEE_BLOCK_HASH_MISMATCH");
    }
  }
  const conversion = convertNativeGasCost({
    gasQuote,
    gasUsed: arbitrumGasComponents?.gasEstimateForL2 ?? args.gasUsed,
    wrappedNative: args.wrappedNative,
    wrappedNativeDecimals: args.wrappedNativeDecimals,
    startToken: args.startToken,
    startTokenDecimals: args.startTokenDecimals,
    conversionRoute: args.conversionRoute,
    poolFees: args.poolFees,
    slippageBps: args.slippageBps,
    ...(l2DataFeeQuote ? { l2DataFeeQuote } : {}),
    ...(arbitrumGasComponents ? { arbitrumGasComponents } : {}),
  });
  return {
    gasQuote,
    ...(l2DataFeeQuote ? { l2DataFeeQuote } : {}),
    ...(arbitrumGasComponents ? { arbitrumGasComponents } : {}),
    conversion,
    executionEnabled: false,
  };
}
