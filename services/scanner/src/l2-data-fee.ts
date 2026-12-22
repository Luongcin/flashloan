import type { ChainId, Hex } from "../../../packages/domain/src/index.js";
import { ReadOnlyRpcClient } from "./rpc-client.js";

const OP_STACK_GAS_PRICE_ORACLE = "0x420000000000000000000000000000000000000F" as const;
const SUPPORTED_OP_STACK_CHAINS = new Set<number>([10, 8453]);
const SELECTOR_GET_L1_FEE = "0x49948e0e";

export interface L2DataFeeQuote {
  chainId: ChainId;
  blockNumber: bigint;
  blockHash: Hex;
  nativeFee: bigint;
  source: "op-stack-gas-price-oracle-getL1Fee";
  oracle: typeof OP_STACK_GAS_PRICE_ORACLE;
  calldataBytes: number;
  executionEnabled: false;
}

function encodeGetL1Fee(calldata: Hex): Hex {
  if (!/^0x(?:[0-9a-fA-F]{2})*$/.test(calldata)) throw new TypeError("L2 fee calldata must be even-length hex bytes");
  const bytes = (calldata.length - 2) / 2;
  if (bytes === 0 || bytes > 131_072) throw new RangeError("L2 fee calldata length is outside supported bounds");
  const offset = (32n).toString(16).padStart(64, "0");
  const length = BigInt(bytes).toString(16).padStart(64, "0");
  const payload = calldata.slice(2).toLowerCase().padEnd(Math.ceil(bytes / 32) * 64, "0");
  return (SELECTOR_GET_L1_FEE + offset + length + payload) as Hex;
}

/**
 * Read the OP Stack GasPriceOracle's getL1Fee(bytes) at one explicit block.
 * Supported chains are deliberately limited to OP Mainnet and Base. This
 * returns only the L1 data component; execution gas remains in GasOracleQuote.
 */
export async function readOpStackL1DataFee(args: {
  chainId: ChainId;
  blockNumber: bigint;
  transactionCalldata: Hex;
  rpc: ReadOnlyRpcClient;
}): Promise<L2DataFeeQuote> {
  if (!SUPPORTED_OP_STACK_CHAINS.has(args.chainId)) throw new Error("L2_DATA_FEE_UNSUPPORTED_CHAIN");
  if (args.blockNumber < 0n) throw new RangeError("blockNumber must be non-negative");
  const data = encodeGetL1Fee(args.transactionCalldata);
  const actualChain = await args.rpc.getChainId();
  if (actualChain !== args.chainId) throw new Error("L2_DATA_FEE_CHAIN_MISMATCH");
  const before = await args.rpc.getBlockByNumber(args.blockNumber);
  if (!before || before.number !== args.blockNumber) throw new Error("L2_DATA_FEE_BLOCK_UNAVAILABLE");
  const code = await args.rpc.getCode(OP_STACK_GAS_PRICE_ORACLE, args.blockNumber);
  if (code === "0x") throw new Error("L2_DATA_FEE_ORACLE_CODE_MISSING");
  const result = await args.rpc.ethCall(OP_STACK_GAS_PRICE_ORACLE, data, args.blockNumber);
  if (!/^0x[0-9a-fA-F]{64}$/.test(result)) throw new Error("L2_DATA_FEE_MALFORMED_RESULT");
  const nativeFee = BigInt(result);
  const after = await args.rpc.getBlockByNumber(args.blockNumber);
  if (!after || after.number !== before.number || after.hash.toLowerCase() !== before.hash.toLowerCase()) {
    throw new Error("L2_DATA_FEE_BLOCK_HASH_CHANGED");
  }
  return {
    chainId: args.chainId,
    blockNumber: before.number,
    blockHash: before.hash,
    nativeFee,
    source: "op-stack-gas-price-oracle-getL1Fee",
    oracle: OP_STACK_GAS_PRICE_ORACLE,
    calldataBytes: (args.transactionCalldata.length - 2) / 2,
    executionEnabled: false,
  };
}
