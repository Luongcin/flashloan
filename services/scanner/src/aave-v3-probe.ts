import type { Address, ChainId, Hex } from "../../../packages/domain/src/index.js";
import { ReadOnlyRpcClient } from "./rpc-client.js";

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const GET_POOL_SELECTOR = "0x026b1d5f" as Hex;

export interface AaveV3MarketProbe {
  chainId: ChainId;
  providerAddress: Address;
  poolAddress: Address;
  blockNumber: bigint;
  blockHash: Hex;
  providerCodeBytes: number;
  poolCodeBytes: number;
  status: "contract_presence_verified";
  limitations: readonly string[];
}

function decodeAddressWord(data: Hex): Address {
  if (!/^0x[0-9a-fA-F]{64}$/.test(data)) {
    throw new Error("Aave getPool() returned malformed ABI data");
  }
  const word = data.slice(2);
  if (!/^0{24}[0-9a-fA-F]{40}$/.test(word)) {
    throw new Error("Aave getPool() returned a non-canonical address word");
  }
  const address = `0x${word.slice(24)}`;
  if (!ADDRESS_RE.test(address) || /^0x0{40}$/i.test(address)) {
    throw new Error("Aave getPool() returned a zero or invalid Pool address");
  }
  return address as Address;
}

/**
 * Read-only Aave V3 market presence probe.
 * It proves only that the configured provider and its current Pool pointer
 * contain bytecode at one pinned block; it does not attest implementation identity,
 * reserve liquidity, flashloan enablement, or profitability.
 */
export async function probeAaveV3Market(args: {
  client: ReadOnlyRpcClient;
  expectedChainId: ChainId;
  providerAddress: Address;
}): Promise<AaveV3MarketProbe> {
  if (!ADDRESS_RE.test(args.providerAddress) || /^0x0{40}$/i.test(args.providerAddress)) {
    throw new TypeError("Aave PoolAddressesProvider must be a non-zero 20-byte address");
  }

  const actualChainId = await args.client.getChainId();
  if (actualChainId !== args.expectedChainId) {
    throw new Error(`Aave RPC chain mismatch: expected ${args.expectedChainId}, received ${actualChainId}`);
  }

  const block = await args.client.getBlockByNumber("latest");
  if (!block) throw new Error("Latest block is unavailable for Aave market probe");

  const providerCode = await args.client.getCode(args.providerAddress, block.number);
  if (providerCode === "0x") throw new Error("Configured Aave PoolAddressesProvider has no code at pinned block");

  const poolData = await args.client.ethCall(args.providerAddress, GET_POOL_SELECTOR, block.number);
  const poolAddress = decodeAddressWord(poolData);
  const poolCode = await args.client.getCode(poolAddress, block.number);
  if (poolCode === "0x") throw new Error("Aave getPool() target has no code at pinned block");

  return {
    chainId: args.expectedChainId,
    providerAddress: args.providerAddress,
    poolAddress,
    blockNumber: block.number,
    blockHash: block.hash,
    providerCodeBytes: (providerCode.length - 2) / 2,
    poolCodeBytes: (poolCode.length - 2) / 2,
    status: "contract_presence_verified",
    limitations: [
      "Bytecode presence is not a bytecode identity or audit attestation.",
      "Reserve listing, flashloan enablement, available liquidity, premium, and asset compatibility are not checked.",
      "No transaction was signed or submitted."
    ]
  };
}
