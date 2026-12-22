#!/usr/bin/env node
import { scanFactoryAndMarket } from "../dist/services/scanner/src/main.js";
import { listProviderDeployments } from "../dist/services/scanner/src/provider-deployments.js";

const [chainText, fromBlockText, toBlockText] = process.argv.slice(2);
const chainId = Number(chainText);
if (!Number.isSafeInteger(chainId) || chainId <= 0 || !/^\\d+$/.test(fromBlockText ?? "") || (toBlockText !== undefined && !/^\\d+$/.test(toBlockText))) {
  console.error("Usage: npm run scan:factories -- <chainId> <fromBlock> [toBlock]");
  process.exitCode = 2;
} else {
  try {
    const factory = listProviderDeployments(chainId, "uniswap_v2_flash_swap").find(item => item.kind === "factory");
    if (!factory) throw new Error("No sourced Uniswap V2 factory is registered for this chain");
    const result = await scanFactoryAndMarket({
      config: {
        chainId,
        factory: factory.address,
        source: factory.sourceUrl,
        fromBlock: BigInt(fromBlockText),
        ...(toBlockText === undefined ? {} : { toBlock: BigInt(toBlockText) }),
      },
      env: process.env,
    });
    console.log(JSON.stringify(result, (_key, value) => typeof value === "bigint" ? value.toString() : value, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Factory and market scan failed");
    process.exitCode = 1;
  }
}
