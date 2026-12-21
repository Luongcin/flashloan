import { ReadOnlyRpcClient } from "../dist/services/scanner/src/rpc-client.js";
import { probeAaveV3Market } from "../dist/services/scanner/src/aave-v3-probe.js";

const rpcUrl = process.env.ETHEREUM_RPC_URL;
const providerAddress = process.env.AAVE_V3_ETHEREUM_POOL_ADDRESSES_PROVIDER;
if (!rpcUrl) throw new Error("ETHEREUM_RPC_URL is required");
if (!providerAddress) throw new Error("AAVE_V3_ETHEREUM_POOL_ADDRESSES_PROVIDER is required");

const result = await probeAaveV3Market({
  client: new ReadOnlyRpcClient({ url: rpcUrl }),
  expectedChainId: 1,
  providerAddress
});
console.log(JSON.stringify(result, (_key, value) =>
  typeof value === "bigint" ? value.toString() : value, 2));
