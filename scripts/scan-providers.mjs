#!/usr/bin/env node
import { scanSelectedProviderQuotes } from "../dist/services/scanner/src/main.js";

const [chainText, asset, amountText] = process.argv.slice(2);
const chainId = Number(chainText);
if (!Number.isSafeInteger(chainId) || chainId <= 0 || !/^0x[0-9a-fA-F]{40}$/.test(asset ?? "") || !/^\d+$/.test(amountText ?? "")) {
  console.error("Usage: npm run scan:providers -- <chainId> <assetAddress> <amountBaseUnits>");
  process.exitCode = 2;
} else {
  try {
    const result = await scanSelectedProviderQuotes({
      chainId,
      asset,
      amount: BigInt(amountText),
      env: process.env,
    });
    console.log(JSON.stringify(result, (_key, value) => typeof value === "bigint" ? value.toString() : value, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Provider scan failed");
    process.exitCode = 1;
  }
}
