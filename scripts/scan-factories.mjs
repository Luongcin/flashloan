#!/usr/bin/env node
import { ReadOnlyRpcClient } from "../dist/services/scanner/src/rpc-client.js";
import { PoolRegistry } from "../dist/services/scanner/src/pool-registry.js";
import { discoverV2FactoryPairs } from "../dist/services/scanner/src/factory-discovery.js";
import { listProviderDeployments } from "../dist/services/scanner/src/provider-deployments.js";
import { resolveConfiguredRpc } from "../dist/packages/chains/src/registry.js";

const [chainText, fromBlockText, toBlockText] = process.argv.slice(2);
const chainId = Number(chainText);
if (!Number.isSafeInteger(chainId) || chainId <= 0 || !/^\d+$/.test(fromBlockText ?? "") || (toBlockText !== undefined && !/^\d+$/.test(toBlockText))) {
  console.error("Usage: npm run scan:factories -- <chainId> <fromBlock> [toBlock]");
  process.exitCode = 2;
} else {
  try {
    const factory = listProviderDeployments(chainId, "uniswap_v2_flash_swap").find(item => item.kind === "factory");
    if (!factory) throw new Error("No sourced Uniswap V2 factory is registered for this chain");
    const rpcUrl = resolveConfiguredRpc(chainId, process.env);
    if (!rpcUrl) throw new Error("RPC is not configured for this chain");
    const registry = new PoolRegistry();
    const result = await discoverV2FactoryPairs({
      config: {
        chainId,
        factory: factory.address,
        source: factory.sourceUrl,
        fromBlock: BigInt(fromBlockText),
        ...(toBlockText === undefined ? {} : { toBlock: BigInt(toBlockText) }),
      },
      rpc: new ReadOnlyRpcClient({ url: rpcUrl }),
      registry,
    });
    console.log(JSON.stringify({ ...result, registeredPoolCount: registry.list(chainId).length }, (_key, value) => typeof value === "bigint" ? value.toString() : value, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Factory discovery failed");
    process.exitCode = 1;
  }
}
