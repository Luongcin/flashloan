import type { Address, ChainId } from "../../../packages/domain/src/index.js";
import type { ReadOnlyRpcClient } from "./rpc-client.js";
import { simulatePinnedCall, type SimulationResult } from "./simulation-engine.js";
import { verifyV2StrategyRoute, type V2StrategyRouterStep } from "./v2-router-registry.js";
import {
  encodeV2RequestFlashloanCall,
  encodeV2StrategyData,
  type V2StrategySwapStep,
} from "./v2-strategy-encoder.js";

export interface V2FlashloanStrategySimulationRequest {
  chainId: ChainId;
  from: Address;
  receiver: Address;
  asset: Address;
  amount: bigint;
  blockNumber: bigint;
  steps: readonly V2StrategySwapStep[];
  /** Explicit operator-supplied router/factory and concrete pool mapping for every hop. */
  routerSteps: readonly V2StrategyRouterStep[];
  deadline?: bigint;
  rpc: ReadOnlyRpcClient;
  now?: () => number;
}

export type V2FlashloanStrategySimulationResult =
  | {
      status: "simulated";
      chainId: ChainId;
      blockNumber: bigint;
      blockHash: `0x${string}`;
      receiver: Address;
      asset: Address;
      amount: bigint;
      strategyData: `0x${string}`;
      calldata: `0x${string}`;
      estimatedGas: bigint;
      returnData: `0x${string}`;
      executionEnabled: false;
      mode: "pinned_eth_call";
    }
  | {
      status: "rejected";
      chainId: ChainId;
      blockNumber: bigint;
      reasonCodes: readonly string[];
      executionEnabled: false;
    };

/**
 * Encode a bounded V2 strategy, build the complete receiver calldata, and
 * simulate the owner call at one pinned block. It never signs or broadcasts.
 */
export async function simulateV2FlashloanStrategy(
  request: V2FlashloanStrategySimulationRequest,
): Promise<V2FlashloanStrategySimulationResult> {
  if (request.amount <= 0n) throw new RangeError("Flashloan amount must be positive");
  if (request.blockNumber < 0n) throw new RangeError("Block number must be non-negative");

  const actualChain = await request.rpc.getChainId();
  if (actualChain !== request.chainId) {
    return {
      status: "rejected",
      chainId: request.chainId,
      blockNumber: request.blockNumber,
      reasonCodes: ["SIMULATION_CHAIN_MISMATCH"],
      executionEnabled: false,
    };
  }

  const block = await request.rpc.getBlockByNumber(request.blockNumber);
  if (!block || block.number !== request.blockNumber) {
    return {
      status: "rejected",
      chainId: request.chainId,
      blockNumber: request.blockNumber,
      reasonCodes: ["SIMULATION_BLOCK_UNAVAILABLE"],
      executionEnabled: false,
    };
  }

  if (request.routerSteps.length !== request.steps.length) {
    return { status: "rejected", chainId: request.chainId, blockNumber: request.blockNumber, reasonCodes: ["ROUTER_STEP_COUNT_MISMATCH"], executionEnabled: false };
  }
  try {
    for (let i = 0; i < request.steps.length; i++) {
      const encoded = request.steps[i]!;
      const verified = request.routerSteps[i]!;
      if (encoded.router.toLowerCase() !== verified.deployment.router.toLowerCase() ||
          encoded.path.length !== verified.path.length ||
          encoded.path.some((token, index) => token.toLowerCase() !== verified.path[index]?.toLowerCase())) {
        throw new Error("ROUTER_STEP_CONFIGURATION_MISMATCH");
      }
    }
    const routeEvidence = await verifyV2StrategyRoute({
      chainId: request.chainId, steps: request.routerSteps, rpc: request.rpc, blockNumber: request.blockNumber
    });
    if (routeEvidence.blockNumber !== request.blockNumber || routeEvidence.blockHash.toLowerCase() !== block.hash.toLowerCase()) {
      throw new Error("ROUTER_VERIFICATION_BLOCK_MISMATCH");
    }
  } catch (error) {
    return {
      status: "rejected", chainId: request.chainId, blockNumber: request.blockNumber,
      reasonCodes: [error instanceof Error ? error.message : "ROUTER_VERIFICATION_FAILED"],
      executionEnabled: false
    };
  }

  const strategy = encodeV2StrategyData({
    asset: request.asset,
    currentTimestamp: block.timestamp,
    deadline: request.deadline ?? block.timestamp + 60n,
    steps: request.steps,
  });
  const transaction = encodeV2RequestFlashloanCall({
    receiver: request.receiver,
    asset: request.asset,
    amount: request.amount,
    strategyData: strategy.strategyData,
  });
  const simulation: SimulationResult = await simulatePinnedCall({
    request: {
      chainId: request.chainId,
      from: request.from,
      to: transaction.to,
      data: transaction.data,
      blockNumber: request.blockNumber,
      value: 0n,
    },
    rpc: request.rpc,
    ...(request.now ? { now: request.now } : {}),
  });

  if (simulation.status === "simulated" && simulation.blockHash.toLowerCase() !== block.hash.toLowerCase()) {
    return {
      status: "rejected",
      chainId: request.chainId,
      blockNumber: request.blockNumber,
      reasonCodes: ["SIMULATION_BLOCK_HASH_CHANGED"],
      executionEnabled: false,
    };
  }

  if (simulation.status === "rejected") {
    return {
      status: "rejected",
      chainId: request.chainId,
      blockNumber: request.blockNumber,
      reasonCodes: simulation.reasonCodes,
      executionEnabled: false,
    };
  }
  return {
    status: "simulated",
    chainId: request.chainId,
    blockNumber: simulation.blockNumber,
    blockHash: simulation.blockHash,
    receiver: transaction.to,
    asset: request.asset,
    amount: request.amount,
    strategyData: strategy.strategyData,
    calldata: transaction.data,
    estimatedGas: simulation.estimatedGas,
    returnData: simulation.returnData,
    executionEnabled: false,
    mode: "pinned_eth_call",
  };
}
