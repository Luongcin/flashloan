import type { Address, ChainId, Hex } from "../../../packages/domain/src/index.js";
import type { ReadOnlyRpcClient } from "./rpc-client.js";

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const HASH_RE = /^0x[0-9a-fA-F]{64}$/;
const FACTORY_SELECTOR = "0xc45a0155" as Hex;
const GET_PAIR_SELECTOR = "0xe6a43905" as Hex;
const TOKEN0_SELECTOR = "0x0dfe1681" as Hex;
const TOKEN1_SELECTOR = "0xd21220a7" as Hex;

export interface V2RouterDeployment {
  readonly id: string;
  readonly chainId: ChainId;
  readonly protocol: string;
  readonly router: Address;
  readonly factory: Address;
  readonly sourceUrl: string;
  readonly sourceCheckedAt: string;
  /** A source citation is metadata only; live RPC verification is still mandatory. */
  readonly status: "operator_supplied_official_source";
  readonly executionEligible: false;
}
export interface V2RouterPoolVerification {
  readonly deploymentId: string;
  readonly chainId: ChainId;
  readonly router: Address;
  readonly factory: Address;
  readonly pool: Address;
  readonly token0: Address;
  readonly token1: Address;
  readonly blockNumber: bigint;
  readonly blockHash: Hex;
  readonly routerHasCode: true;
  readonly factoryHasCode: true;
  readonly poolHasCode: true;
  readonly routerFactoryMatches: true;
  readonly factoryPairMatches: true;
  readonly executionEligible: false;
}
function addr(value: string, field: string): asserts value is Address {
  if (!ADDRESS_RE.test(value)) throw new TypeError(field + " must be a 20-byte address");
}
function decodeAddress(data: Hex, field: string): Address {
  if (!/^0x[0-9a-fA-F]{64}$/.test(data) || !/^0{24}/i.test(data.slice(2))) throw new Error("Malformed " + field + " ABI address");
  return ("0x" + data.slice(-40)) as Address;
}
function encodeAddress(value: Address): string { return value.slice(2).toLowerCase().padStart(64, "0"); }

/** Verifies a specific V2 router/pool pair at one pinned block. It never infers a router from a factory. */
export async function verifyV2RouterPoolCompatibility(args: {
  deployment: V2RouterDeployment;
  pool: Address;
  token0: Address;
  token1: Address;
  rpc: ReadOnlyRpcClient;
  blockNumber?: bigint;
}): Promise<V2RouterPoolVerification> {
  const { deployment, rpc } = args;
  addr(deployment.router, "Router"); addr(deployment.factory, "Factory");
  addr(args.pool, "Pool"); addr(args.token0, "token0"); addr(args.token1, "token1");
  if (!deployment.id.trim() || !deployment.protocol.trim() || !deployment.sourceUrl.startsWith("https://")) throw new TypeError("Router deployment requires an ID, protocol, and HTTPS source URL");
  if (deployment.status !== "operator_supplied_official_source" || deployment.executionEligible !== false) throw new Error("Router deployment metadata is not eligible for verification");
  if (args.token0.toLowerCase() >= args.token1.toLowerCase()) throw new Error("Tokens must be distinct and sorted as token0/token1");
  if (await rpc.getChainId() !== deployment.chainId) throw new Error("RPC chain mismatch for router verification");
  const block = await rpc.getBlockByNumber(args.blockNumber ?? "latest");
  if (!block) throw new Error("Router verification block is unavailable");
  const at = block.number;
  const [routerCode, factoryCode, poolCode, routerFactoryData, factoryPairData, poolToken0Data, poolToken1Data] = await Promise.all([
    rpc.getCode(deployment.router, at), rpc.getCode(deployment.factory, at), rpc.getCode(args.pool, at),
    rpc.ethCall(deployment.router, FACTORY_SELECTOR, at),
    rpc.ethCall(deployment.factory, (GET_PAIR_SELECTOR + encodeAddress(args.token0) + encodeAddress(args.token1)) as Hex, at),
    rpc.ethCall(args.pool, TOKEN0_SELECTOR, at), rpc.ethCall(args.pool, TOKEN1_SELECTOR, at)
  ]);
  if (routerCode === "0x") throw new Error("ROUTER_HAS_NO_CODE");
  if (factoryCode === "0x") throw new Error("FACTORY_HAS_NO_CODE");
  if (poolCode === "0x") throw new Error("POOL_HAS_NO_CODE");
  if (decodeAddress(routerFactoryData, "router.factory").toLowerCase() !== deployment.factory.toLowerCase()) throw new Error("ROUTER_FACTORY_MISMATCH");
  if (decodeAddress(factoryPairData, "factory.getPair").toLowerCase() !== args.pool.toLowerCase()) throw new Error("FACTORY_POOL_MISMATCH");
  if (decodeAddress(poolToken0Data, "pool.token0").toLowerCase() !== args.token0.toLowerCase() ||
      decodeAddress(poolToken1Data, "pool.token1").toLowerCase() !== args.token1.toLowerCase()) throw new Error("POOL_TOKEN_MISMATCH");
  const after = await rpc.getBlockByNumber(at);
  if (!after || !HASH_RE.test(after.hash) || after.hash.toLowerCase() !== block.hash.toLowerCase()) throw new Error("ROUTER_VERIFICATION_REORG_DETECTED");
  return {
    deploymentId: deployment.id, chainId: deployment.chainId, router: deployment.router,
    factory: deployment.factory, pool: args.pool, token0: args.token0, token1: args.token1,
    blockNumber: at, blockHash: block.hash, routerHasCode: true, factoryHasCode: true,
    poolHasCode: true, routerFactoryMatches: true, factoryPairMatches: true, executionEligible: false
  };
}


export interface V2StrategyRouterStep {
  readonly deployment: V2RouterDeployment;
  /** One concrete factory pair for every adjacent token pair in path. */
  readonly pools: readonly Address[];
  readonly path: readonly Address[];
}

/** Verifies every underlying pool hop before a strategy can reach simulation. */
export async function verifyV2StrategyRoute(args: {
  chainId: ChainId;
  steps: readonly V2StrategyRouterStep[];
  rpc: ReadOnlyRpcClient;
  blockNumber?: bigint;
}): Promise<{
  readonly verifications: readonly V2RouterPoolVerification[];
  readonly blockNumber: bigint;
  readonly blockHash: Hex;
  readonly executionEligible: false;
}> {
  if (args.steps.length < 2 || args.steps.length > 4) throw new RangeError("V2 strategy must contain 2..4 router steps");
  const verifications: V2RouterPoolVerification[] = [];
  for (const step of args.steps) {
    if (step.deployment.chainId !== args.chainId) throw new Error("ROUTER_CHAIN_MISMATCH");
    if (step.path.length < 2 || step.path.length > 5) throw new RangeError("Each V2 route path must contain 2..5 tokens");
    if (step.pools.length !== step.path.length - 1) throw new Error("POOL_PATH_LENGTH_MISMATCH");
    for (let i = 0; i < step.path.length - 1; i++) {
      const input = step.path[i]!;
      const output = step.path[i + 1]!;
      const sorted = input.toLowerCase() < output.toLowerCase() ? [input, output] as const : [output, input] as const;
      verifications.push(await verifyV2RouterPoolCompatibility({
        deployment: step.deployment, pool: step.pools[i]!, token0: sorted[0], token1: sorted[1],
        rpc: args.rpc, ...(args.blockNumber === undefined ? {} : { blockNumber: args.blockNumber })
      }));
    }
  }
  const first = verifications[0]!;
  if (verifications.some(item => item.blockNumber !== first.blockNumber || item.blockHash.toLowerCase() !== first.blockHash.toLowerCase())) {
    throw new Error("V2_ROUTE_VERIFICATION_BLOCK_MISMATCH");
  }
  return { verifications, blockNumber: first.blockNumber, blockHash: first.blockHash, executionEligible: false };
}
