import type { Address, Hex } from "../../../packages/domain/src/index.js";
import { ReadOnlyRpcClient } from "./rpc-client.js";

const GET_RESERVES_LIST = "0xd1946dbc" as Hex;
const FLASHLOAN_PREMIUM_TOTAL = "0x074b2e43" as Hex;
const ERC20_BALANCE_OF = "0x70a08231" as Hex;
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const MAX_RESERVES = 128;

export interface AaveReserveLiquidity {
  asset: Address;
  poolUnderlyingBalance: bigint;
  flashloanEnabled: "not_checked";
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

/** Read-only reserve list, current Pool premium and underlying balances at one pinned block. */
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
    const data = await args.client.ethCall(
      asset,
      `${ERC20_BALANCE_OF}${args.poolAddress.slice(2).toLowerCase().padStart(64, "0")}` as Hex,
      args.blockNumber
    );
    return {
      asset,
      poolUnderlyingBalance: decodeUint(data, "ERC-20 balanceOf(Pool)"),
      flashloanEnabled: "not_checked" as const
    };
  }));
  return {
    poolAddress: args.poolAddress,
    blockNumber: args.blockNumber,
    blockHash: args.blockHash,
    flashloanPremiumBps,
    reserves,
    limitations: [
      "Underlying token balance at the Pool is a liquidity indicator, not a guaranteed borrowable amount.",
      "Per-reserve flashloan-enabled configuration bit has not been checked; do not infer eligibility from balance.",
      "Token transfer restrictions, reserve pause/state, amount limits, and execution-time changes are not tested.",
      "No transaction was signed or submitted."
    ]
  };
}
