import type { Address, Hex } from "../../../packages/domain/src/index.js";
import { ReadOnlyRpcClient } from "./rpc-client.js";

const GET_RESERVES_LIST = "0xd1946dbc" as Hex;
const GET_CONFIGURATION = "0xc44b11f7" as Hex;
const FLASHLOAN_PREMIUM_TOTAL = "0x074b2e43" as Hex;
const ERC20_BALANCE_OF = "0x70a08231" as Hex;
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const MAX_RESERVES = 128;

export type AaveReserveEligibility = "preflight_candidate" | "not_eligible";
export interface AaveReserveLiquidity {
  asset: Address;
  poolUnderlyingBalance: bigint;
  configuration: bigint;
  active: boolean;
  frozen: boolean;
  paused: boolean;
  flashloanEnabled: boolean;
  eligibility: AaveReserveEligibility;
}
export interface AaveReserveSnapshot {
  poolAddress: Address;
  blockNumber: bigint;
  blockHash: Hex;
  flashloanPremiumBps: bigint;
  reserves: readonly AaveReserveLiquidity[];
  limitations: readonly string[];
}

function word(data: Hex, index: number): string {
  const start = 2 + index * 64;
  const value = data.slice(start, start + 64);
  if (value.length !== 64 || !/^[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error("Malformed Aave ABI word");
  }
  return value;
}
function decodeUint(data: Hex, label: string): bigint {
  if (!/^0x[0-9a-fA-F]{64}$/.test(data)) throw new Error(`Malformed ${label} response`);
  return BigInt(data);
}
function decodeReserves(data: Hex): Address[] {
  if (!/^0x(?:[0-9a-fA-F]{64})+$/.test(data) || data.length < 130) {
    throw new Error("Malformed Aave getReservesList() response");
  }
  if (BigInt("0x" + word(data, 0)) !== 32n) throw new Error("Unsupported Aave reserves array offset");
  const count = Number(BigInt("0x" + word(data, 1)));
  if (!Number.isSafeInteger(count) || count > MAX_RESERVES) throw new Error("Aave reserve count exceeds safety limit");
  if (data.length !== 2 + (2 + count) * 64) throw new Error("Aave reserves array length mismatch");
  const seen = new Set<string>();
  const reserves: Address[] = [];
  for (let i = 0; i < count; i++) {
    const raw = word(data, i + 2);
    if (!/^0{24}[0-9a-fA-F]{40}$/.test(raw)) throw new Error("Aave reserve list contains non-canonical address");
    const address = `0x${raw.slice(24)}` as Address;
    if (!ADDRESS_RE.test(address) || /^0x0{40}$/i.test(address)) throw new Error("Aave reserve list contains zero address");
    const key = address.toLowerCase();
    if (seen.has(key)) throw new Error("Aave reserve list contains duplicate asset");
    seen.add(key);
    reserves.push(address);
  }
  return reserves;
}
function decodeConfiguration(data: Hex): bigint {
  // getConfiguration(address) returns a single static tuple containing uint256 data.
  return decodeUint(data, "getConfiguration(address)");
}
function bit(value: bigint, offset: bigint): boolean {
  return ((value >> offset) & 1n) === 1n;
}

/** Read-only Aave reserve screening at one pinned block. A candidate is not an execution guarantee. */
export async function readAaveV3Reserves(args: {
  client: ReadOnlyRpcClient;
  poolAddress: Address;
  blockNumber: bigint;
  blockHash: Hex;
}): Promise<AaveReserveSnapshot> {
  if (!ADDRESS_RE.test(args.poolAddress) || /^0x0{40}$/i.test(args.poolAddress)) {
    throw new TypeError("Aave Pool must be a non-zero 20-byte address");
  }
  if (args.blockNumber < 0n) throw new RangeError("blockNumber must be non-negative");
  const [reservesData, premiumData] = await Promise.all([
    args.client.ethCall(args.poolAddress, GET_RESERVES_LIST, args.blockNumber),
    args.client.ethCall(args.poolAddress, FLASHLOAN_PREMIUM_TOTAL, args.blockNumber)
  ]);
  const assets = decodeReserves(reservesData);
  const flashloanPremiumBps = decodeUint(premiumData, "FLASHLOAN_PREMIUM_TOTAL");
  if (flashloanPremiumBps > 10_000n) throw new Error("Aave flashloan premium exceeds 10000 bps sanity bound");
  const reserves = await Promise.all(assets.map(async asset => {
    const assetArg = asset.slice(2).toLowerCase().padStart(64, "0");
    const poolArg = args.poolAddress.slice(2).toLowerCase().padStart(64, "0");
    const [balanceData, configurationData] = await Promise.all([
      args.client.ethCall(asset, `${ERC20_BALANCE_OF}${poolArg}` as Hex, args.blockNumber),
      args.client.ethCall(args.poolAddress, `${GET_CONFIGURATION}${assetArg}` as Hex, args.blockNumber)
    ]);
    const poolUnderlyingBalance = decodeUint(balanceData, "ERC-20 balanceOf(Pool)");
    const configuration = decodeConfiguration(configurationData);
    const active = bit(configuration, 56n);
    const frozen = bit(configuration, 57n);
    const paused = bit(configuration, 60n);
    const flashloanEnabled = bit(configuration, 63n);
    const eligibility = active && !paused && flashloanEnabled && poolUnderlyingBalance > 0n
      ? "preflight_candidate" as const
      : "not_eligible" as const;
    return { asset, poolUnderlyingBalance, configuration, active, frozen, paused, flashloanEnabled, eligibility };
  }));
  return {
    poolAddress: args.poolAddress,
    blockNumber: args.blockNumber,
    blockHash: args.blockHash,
    flashloanPremiumBps,
    reserves,
    limitations: [
      "preflight_candidate is only a preliminary screen, not proof that a requested amount can be borrowed or a flashloan will succeed.",
      "Underlying token balance is an indicator only; token transfer restrictions, reserve-specific validation and execution-time state can still cause failure.",
      "Frozen status is reported separately; the flashloan gate uses active, paused and flashloan-enabled bits.",
      "All reads are pinned to one block; no transaction was signed or submitted."
    ]
  };
}
