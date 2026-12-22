import { ReadOnlyRpcClient } from "../dist/services/scanner/src/rpc-client.js";
import { probeAaveV3Market } from "../dist/services/scanner/src/aave-v3-probe.js";
import { readAaveV3Reserves } from "../dist/services/scanner/src/aave-v3-reserves.js";

const rpcUrl = process.env.ETHEREUM_RPC_URL;
const providerAddress = process.env.AAVE_V3_ETHEREUM_POOL_ADDRESSES_PROVIDER;
if (!rpcUrl) throw new Error("ETHEREUM_RPC_URL is required");
if (!providerAddress) throw new Error("AAVE_V3_ETHEREUM_POOL_ADDRESSES_PROVIDER is required");

const client = new ReadOnlyRpcClient({ url: rpcUrl });
const market = await probeAaveV3Market({
  client,
  expectedChainId: 1,
  providerAddress
});
const reserves = await readAaveV3Reserves({
  client,
  poolAddress: market.poolAddress,
  blockNumber: market.blockNumber,
  blockHash: market.blockHash
});
console.log(JSON.stringify({ market, reserves }, (_key, value) =>
  typeof value === "bigint" ? value.toString() : value, 2));
