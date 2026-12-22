import type { Address, Hex } from "../../../packages/domain/src/index.js";

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const MAX_SWAP_STEPS = 4;
const MAX_PATH_LENGTH = 5;
const MAX_DEADLINE_WINDOW_SECONDS = 300;

export interface V2StrategySwapStep {
  router: Address;
  path: readonly Address[];
  minAmountOut: bigint;
}

export interface V2StrategyEncodingRequest {
  asset: Address;
  deadline: bigint;
  currentTimestamp: bigint;
  steps: readonly V2StrategySwapStep[];
}

export interface EncodedV2Strategy {
  strategyData: Hex;
  selector: "abi.encode((uint256,(address,address[],uint256)[]))";
  deadline: bigint;
  stepCount: number;
  executionEnabled: false;
}

function uintWord(value: bigint, label: string): string {
  if (value < 0n || value >= (1n << 256n)) throw new RangeError(label + " is outside uint256");
  return value.toString(16).padStart(64, "0");
}

function addressWord(value: Address, label: string): string {
  if (!ADDRESS_RE.test(value)) throw new TypeError("Invalid " + label + " address");
  return value.slice(2).toLowerCase().padStart(64, "0");
}

function encodeAddressArray(values: readonly Address[]): string {
  return uintWord(BigInt(values.length), "path length") +
    values.map((value, index) => addressWord(value, "path token " + index)).join("");
}

function encodeStep(step: V2StrategySwapStep): string {
  const path = encodeAddressArray(step.path);
  // SwapStep head: router, path offset, minAmountOut. The dynamic path tail starts at byte 96.
  return addressWord(step.router, "router") +
    uintWord(96n, "path offset") +
    uintWord(step.minAmountOut, "minAmountOut") +
    path;
}

/**
 * ABI-encodes the exact StrategyData tuple expected by V2ArbitrageReceiver.
 * This is only the bytes argument to requestFlashloan; it does not construct,
 * sign, authorize, or submit an outer transaction.
 */
export function encodeV2StrategyData(request: V2StrategyEncodingRequest): EncodedV2Strategy {
  if (!ADDRESS_RE.test(request.asset)) throw new TypeError("Invalid borrowed asset address");
  if (request.currentTimestamp < 0n) throw new RangeError("Current timestamp must be non-negative");
  if (request.deadline < request.currentTimestamp ||
      request.deadline > request.currentTimestamp + BigInt(MAX_DEADLINE_WINDOW_SECONDS)) {
    throw new RangeError("Strategy deadline must be within the next 300 seconds");
  }
  if (request.steps.length < 2 || request.steps.length > MAX_SWAP_STEPS) {
    throw new RangeError("Strategy must contain between 2 and 4 swap steps");
  }

  let currentToken = request.asset.toLowerCase();
  for (let i = 0; i < request.steps.length; i++) {
    const step = request.steps[i]!;
    if (!ADDRESS_RE.test(step.router)) throw new TypeError("Invalid router address at step " + i);
    if (step.minAmountOut <= 0n) throw new RangeError("minAmountOut must be positive at step " + i);
    if (step.path.length < 2 || step.path.length > MAX_PATH_LENGTH) {
      throw new RangeError("Each path must contain between 2 and 5 tokens");
    }
    const seen = new Set<string>();
    for (const [j, token] of step.path.entries()) {
      if (!ADDRESS_RE.test(token)) throw new TypeError("Invalid token address at step " + i + ", index " + j);
      const normalized = token.toLowerCase();
      if (seen.has(normalized)) throw new Error("Repeated token in path at step " + i);
      seen.add(normalized);
    }
    if (step.path[0]!.toLowerCase() !== currentToken) {
      throw new Error("Step " + i + " input token does not match previous output");
    }
    currentToken = step.path[step.path.length - 1]!.toLowerCase();
  }
  if (currentToken !== request.asset.toLowerCase()) {
    throw new Error("Strategy route must close in the borrowed asset");
  }

  // A dynamic array of dynamic tuples: offsets are relative to the element-head
  // region immediately after the array length word.
  const encodedSteps = request.steps.map(encodeStep);
  let tupleOffset = request.steps.length * 32;
  const offsets: string[] = [];
  for (const encoded of encodedSteps) {
    offsets.push(uintWord(BigInt(tupleOffset), "tuple offset"));
    tupleOffset += encoded.length / 2;
  }
  const encodedArray = uintWord(BigInt(request.steps.length), "step count") +
    offsets.join("") + encodedSteps.join("");

  // StrategyData head: deadline + offset to steps array (64 bytes).
  const strategyData = ("0x" + uintWord(request.deadline, "deadline") +
    uintWord(64n, "steps offset") + encodedArray) as Hex;
  return {
    strategyData,
    selector: "abi.encode((uint256,(address,address[],uint256)[]))",
    deadline: request.deadline,
    stepCount: request.steps.length,
    executionEnabled: false,
  };
}
