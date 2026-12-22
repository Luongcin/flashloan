import type { ChainId, Hex } from "../../../packages/domain/src/index.js";
import { ReadOnlyRpcClient } from "./rpc-client.js";

export interface GasOracleQuote {
  chainId: ChainId;
  blockNumber: bigint;
  blockHash: Hex;
  baseFeePerGas: bigint;
  priorityFeePerGas: bigint;
  maxFeePerGas: bigint;
  gasPriceEstimate: bigint;
  gasUsedRatio: number;
  observedAt: number;
  source: "eth_feeHistory";
  /** Native-chain units (wei on EVM chains); not converted to a route token. */
  denomination: "native";
  executionEnabled: false;
}

interface FeeHistoryResponse {
  oldestBlock: string;
  baseFeePerGas: string[];
  gasUsedRatio: number[];
  reward?: string[][];
}

function parseQuantity(value: unknown, label: string): bigint {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]+$/.test(value)) {
    throw new Error("GAS_ORACLE_INVALID_" + label.toUpperCase());
  }
  return BigInt(value);
}

/**
 * Read EIP-1559 fee data for one explicit block. Uses eth_feeHistory rather
 * than unpinned eth_gasPrice and binds the quote to a verified block hash.
 * This is a native-token gas quote only; callers must not treat it as a
 * start-token cost without a separately verified conversion price.
 */
export async function readPinnedGasQuote(args: {
  chainId: ChainId;
  blockNumber: bigint;
  rpc: ReadOnlyRpcClient;
  now?: () => number;
}): Promise<GasOracleQuote> {
  if (args.blockNumber < 0n) throw new RangeError("blockNumber must be non-negative");
  const actualChain = await args.rpc.getChainId();
  if (actualChain !== args.chainId) throw new Error("GAS_ORACLE_CHAIN_MISMATCH");
  const block = await args.rpc.getBlockByNumber(args.blockNumber);
  if (!block || block.number !== args.blockNumber) throw new Error("GAS_ORACLE_BLOCK_UNAVAILABLE");

  const tag = "0x" + args.blockNumber.toString(16);
  const history = await args.rpc.call<FeeHistoryResponse>("eth_feeHistory", [ "0x1", tag, [50] ]);
  if (!history || !Array.isArray(history.baseFeePerGas) || history.baseFeePerGas.length !== 2 ||
      !Array.isArray(history.gasUsedRatio) || history.gasUsedRatio.length !== 1) {
    throw new Error("GAS_ORACLE_MALFORMED_FEE_HISTORY");
  }
  if (parseQuantity(history.oldestBlock, "oldest_block") !== args.blockNumber) {
    throw new Error("GAS_ORACLE_BLOCK_MISMATCH");
  }
  const baseFeePerGas = parseQuantity(history.baseFeePerGas[0], "base_fee");
  const nextBaseFee = parseQuantity(history.baseFeePerGas[1], "next_base_fee");
  const rewardRow = history.reward?.[0];
  const priorityFeePerGas = rewardRow?.[0] === undefined ? 0n : parseQuantity(rewardRow[0], "priority_fee");
  const gasUsedRatio = history.gasUsedRatio[0];
  if (typeof gasUsedRatio !== "number" || !Number.isFinite(gasUsedRatio) || gasUsedRatio < 0 || gasUsedRatio > 1) {
    throw new Error("GAS_ORACLE_INVALID_GAS_USED_RATIO");
  }
  if (baseFeePerGas < 0n || nextBaseFee < 0n || priorityFeePerGas < 0n) {
    throw new Error("GAS_ORACLE_NEGATIVE_FEE");
  }
  const observedAt = (args.now ?? Date.now)();
  if (!Number.isSafeInteger(observedAt) || observedAt <= 0) throw new Error("GAS_ORACLE_INVALID_TIMESTAMP");
  const maxFeePerGas = baseFeePerGas * 2n + priorityFeePerGas;
  return {
    chainId: args.chainId,
    blockNumber: block.number,
    blockHash: block.hash,
    baseFeePerGas,
    priorityFeePerGas,
    maxFeePerGas,
    gasPriceEstimate: baseFeePerGas + priorityFeePerGas,
    gasUsedRatio,
    observedAt,
    source: "eth_feeHistory",
    denomination: "native",
    executionEnabled: false,
  };
}
