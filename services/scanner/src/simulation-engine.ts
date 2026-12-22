import type { Address, ChainId, Hex } from "../../../packages/domain/src/index.js";
import { ReadOnlyRpcClient, RpcRequestError } from "./rpc-client.js";

export interface SimulationRequest {
  chainId: ChainId;
  from: Address;
  to: Address;
  data: Hex;
  blockNumber: bigint;
  value?: bigint;
  gasLimit?: bigint;
}
export type SimulationResult =
  | {
      status: "simulated";
      chainId: ChainId;
      blockNumber: bigint;
      blockHash: Hex;
      returnData: Hex;
      estimatedGas: bigint;
      simulatedAt: number;
      mode: "pinned_eth_call";
      executionEnabled: false;
    }
  | {
      status: "rejected";
      chainId: ChainId;
      blockNumber: bigint;
      reasonCodes: readonly string[];
      executionEnabled: false;
    };

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const DATA_RE = /^0x(?:[0-9a-fA-F]{2})*$/;
const QUANTITY_RE = /^0x(?:0|[1-9a-fA-F][0-9a-fA-F]*)$/;

function quantity(value: bigint, label: string): string {
  if (value < 0n) throw new RangeError(label + " must be non-negative");
  return "0x" + value.toString(16);
}

/**
 * Simulate a fully encoded call against one pinned block using eth_call and
 * eth_estimateGas. This is not a fork and does not submit or sign a transaction.
 */
export async function simulatePinnedCall(args: {
  request: SimulationRequest;
  rpc: ReadOnlyRpcClient;
  now?: () => number;
}): Promise<SimulationResult> {
  const request = args.request;
  if (!ADDRESS_RE.test(request.from) || !ADDRESS_RE.test(request.to) || !DATA_RE.test(request.data)) {
    throw new TypeError("Simulation requires valid from/to addresses and even-length calldata");
  }
  if (request.blockNumber < 0n) throw new RangeError("Simulation block number must be non-negative");
  const actualChain = await args.rpc.getChainId();
  if (actualChain !== request.chainId) {
    return { status: "rejected", chainId: request.chainId, blockNumber: request.blockNumber,
      reasonCodes: ["SIMULATION_CHAIN_MISMATCH"], executionEnabled: false };
  }
  const block = await args.rpc.getBlockByNumber(request.blockNumber);
  if (!block || block.number !== request.blockNumber) {
    return { status: "rejected", chainId: request.chainId, blockNumber: request.blockNumber,
      reasonCodes: ["SIMULATION_BLOCK_UNAVAILABLE"], executionEnabled: false };
  }

  const call: Record<string, string> = {
    from: request.from,
    to: request.to,
    data: request.data,
    ...(request.value === undefined ? {} : { value: quantity(request.value, "value") }),
    ...(request.gasLimit === undefined ? {} : { gas: quantity(request.gasLimit, "gasLimit") }),
  };
  let returnData: Hex;
  try {
    returnData = await args.rpc.call<Hex>("eth_call", [call, "0x" + request.blockNumber.toString(16)]);
    if (!DATA_RE.test(returnData)) throw new Error("Malformed eth_call return data");
  } catch (error) {
    const reason = error instanceof RpcRequestError && error.code === "RPC_ERROR"
      ? "SIMULATION_CALL_REVERTED" : "SIMULATION_CALL_FAILED";
    return { status: "rejected", chainId: request.chainId, blockNumber: request.blockNumber,
      reasonCodes: [reason], executionEnabled: false };
  }

  let estimatedGas: bigint;
  try {
    const estimate = await args.rpc.call<string>("eth_estimateGas", [call, "0x" + request.blockNumber.toString(16)]);
    if (typeof estimate !== "string" || !QUANTITY_RE.test(estimate)) throw new Error("Malformed gas estimate");
    estimatedGas = BigInt(estimate);
    if (estimatedGas <= 0n) throw new Error("Gas estimate must be positive");
  } catch {
    return { status: "rejected", chainId: request.chainId, blockNumber: request.blockNumber,
      reasonCodes: ["SIMULATION_GAS_ESTIMATE_FAILED"], executionEnabled: false };
  }

  const finalBlock = await args.rpc.getBlockByNumber(request.blockNumber);
  if (!finalBlock || finalBlock.hash.toLowerCase() !== block.hash.toLowerCase()) {
    return { status: "rejected", chainId: request.chainId, blockNumber: request.blockNumber,
      reasonCodes: ["SIMULATION_BLOCK_HASH_CHANGED"], executionEnabled: false };
  }
  const simulatedAt = (args.now ?? Date.now)();
  if (!Number.isSafeInteger(simulatedAt) || simulatedAt <= 0) {
    return { status: "rejected", chainId: request.chainId, blockNumber: request.blockNumber,
      reasonCodes: ["SIMULATION_INVALID_TIMESTAMP"], executionEnabled: false };
  }
  return {
    status: "simulated",
    chainId: request.chainId,
    blockNumber: request.blockNumber,
    blockHash: block.hash,
    returnData,
    estimatedGas,
    simulatedAt,
    mode: "pinned_eth_call",
    executionEnabled: false,
  };
}
