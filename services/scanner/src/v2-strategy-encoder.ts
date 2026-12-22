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


const KECCAK_MASK = (1n << 64n) - 1n;
const KECCAK_ROTATION = [
  0, 1, 62, 28, 27,
  36, 44, 6, 55, 20,
  3, 10, 43, 25, 39,
  41, 45, 15, 21, 8,
  18, 2, 61, 56, 14,
] as const;
const KECCAK_ROUND_CONSTANTS = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an,
  0x8000000080008000n, 0x000000000000808bn, 0x0000000080000001n,
  0x8000000080008081n, 0x8000000000008009n, 0x000000000000008an,
  0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n,
  0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n,
  0x000000000000800an, 0x800000008000000an, 0x8000000080008081n,
  0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
] as const;

function rotateLane(value: bigint, shift: number): bigint {
  if (shift === 0) return value;
  const bits = BigInt(shift);
  return ((value << bits) | (value >> (64n - bits))) & KECCAK_MASK;
}

function keccakPermutation(state: bigint[]): void {
  for (const roundConstant of KECCAK_ROUND_CONSTANTS) {
    const columns = new Array<bigint>(5);
    for (let x = 0; x < 5; x++) {
      columns[x] = state[x]! ^ state[x + 5]! ^ state[x + 10]! ^ state[x + 15]! ^ state[x + 20]!;
    }
    const delta = columns.map((value, x) =>
      columns[(x + 4) % 5]! ^ rotateLane(columns[(x + 1) % 5]!, 1));
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 5; x++) state[x + 5 * y] = state[x + 5 * y]! ^ delta[x]!;
    }

    const rotated = new Array<bigint>(25).fill(0n);
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 5; x++) {
        const destinationX = y;
        const destinationY = (2 * x + 3 * y) % 5;
        rotated[destinationX + 5 * destinationY] =
          rotateLane(state[x + 5 * y]!, KECCAK_ROTATION[x + 5 * y]!);
      }
    }
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 5; x++) {
        state[x + 5 * y] = rotated[x + 5 * y]! ^
          ((~rotated[(x + 1) % 5 + 5 * y]!) & rotated[(x + 2) % 5 + 5 * y]!);
      }
    }
    state[0] = state[0]! ^ roundConstant;
  }
}

/** Ethereum Keccak-256 (legacy Keccak padding, not NIST SHA3-256). */
export function keccak256Utf8(value: string): Hex {
  const bytes = new TextEncoder().encode(value);
  const rate = 136;
  const paddedLength = Math.ceil((bytes.length + 1) / rate) * rate;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[bytes.length] = 0x01;
  padded[padded.length - 1] = padded[padded.length - 1]! | 0x80;

  const state = new Array<bigint>(25).fill(0n);
  for (let offset = 0; offset < padded.length; offset += rate) {
    for (let lane = 0; lane < rate / 8; lane++) {
      let value = 0n;
      for (let byte = 0; byte < 8; byte++) {
        value |= BigInt(padded[offset + lane * 8 + byte]!) << BigInt(byte * 8);
      }
      state[lane] = state[lane]! ^ value;
    }
    keccakPermutation(state);
  }

  const output: number[] = [];
  for (let lane = 0; lane < 4; lane++) {
    for (let byte = 0; byte < 8; byte++) {
      output.push(Number((state[lane]! >> BigInt(byte * 8)) & 0xffn));
    }
  }
  return ("0x" + output.map((byte) => byte.toString(16).padStart(2, "0")).join("")) as Hex;
}

export function functionSelector(signature: string): Hex {
  if (!signature || !/^[A-Za-z_][A-Za-z0-9_]*\\(.*\\)$/.test(signature)) {
    throw new TypeError("Invalid canonical function signature");
  }
  return keccak256Utf8(signature).slice(0, 10) as Hex;
}

export interface EncodedFlashloanRequest {
  to: Address;
  data: Hex;
  selector: Hex;
  strategyDataBytes: number;
  executionEnabled: false;
}

/**
 * Encodes requestFlashloan(address,uint256,bytes) and returns the receiver as
 * the transaction target. This is calldata only: no signing or submission.
 */
export function encodeV2RequestFlashloanCall(args: {
  receiver: Address;
  asset: Address;
  amount: bigint;
  strategyData: Hex;
}): EncodedFlashloanRequest {
  if (!ADDRESS_RE.test(args.receiver)) throw new TypeError("Invalid receiver address");
  if (!ADDRESS_RE.test(args.asset)) throw new TypeError("Invalid borrowed asset address");
  if (args.amount <= 0n) throw new RangeError("Flashloan amount must be positive");
  if (!/^0x(?:[0-9a-fA-F]{2})*$/.test(args.strategyData)) {
    throw new TypeError("Strategy data must be even-length hex bytes");
  }

  const payload = args.strategyData.slice(2).toLowerCase();
  const byteLength = payload.length / 2;
  const paddedPayload = payload.padEnd(Math.ceil(byteLength / 32) * 64, "0");
  const signature = "requestFlashloan(address,uint256,bytes)";
  const selector = functionSelector(signature);
  const head = addressWord(args.asset, "borrowed asset") +
    uintWord(args.amount, "flashloan amount") +
    uintWord(96n, "strategy data offset");
  const tail = uintWord(BigInt(byteLength), "strategy data length") + paddedPayload;
  return {
    to: args.receiver,
    data: (selector + head + tail) as Hex,
    selector,
    strategyDataBytes: byteLength,
    executionEnabled: false,
  };
}
