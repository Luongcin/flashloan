import type { ChainId, Hex } from "../../../packages/domain/src/index.js";

export interface JsonRpcResponse<T> {
  jsonrpc: "2.0";
  id: number;
  result?: T;
  error?: { code: number; message: string; data?: unknown };
}

export class RpcRequestError extends Error {
  constructor(
    message: string,
    readonly code: "HTTP_ERROR" | "RPC_ERROR" | "INVALID_RESPONSE" | "NETWORK_ERROR" | "TIMEOUT",
    readonly rpcCode?: number,
  ) {
    super(message);
    this.name = "RpcRequestError";
  }
}

export interface RpcClientOptions {
  url: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/** Minimal read-only JSON-RPC client. It exposes no transaction submission method. */
export class ReadOnlyRpcClient {
  private requestId = 0;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: RpcClientOptions) {
    const parsed = new URL(options.url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new TypeError("RPC URL must use HTTP or HTTPS");
    }
    this.timeoutMs = options.timeoutMs ?? 10_000;
    if (!Number.isSafeInteger(this.timeoutMs) || this.timeoutMs <= 0) {
      throw new RangeError("timeoutMs must be a positive safe integer");
    }
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async call<T>(method: string, params: readonly unknown[] = []): Promise<T> {
    const id = ++this.requestId;
    let response: Response;
    try {
      response = await this.fetchImpl(this.options.url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") {
        throw new RpcRequestError("RPC request timed out", "TIMEOUT");
      }
      throw new RpcRequestError("RPC network request failed", "NETWORK_ERROR");
    }

    if (!response.ok) throw new RpcRequestError(`RPC HTTP status ${response.status}`, "HTTP_ERROR");

    let payload: JsonRpcResponse<T>;
    try {
      payload = await response.json() as JsonRpcResponse<T>;
    } catch {
      throw new RpcRequestError("RPC returned invalid JSON", "INVALID_RESPONSE");
    }

    if (!payload || payload.jsonrpc !== "2.0" || payload.id !== id) {
      throw new RpcRequestError("RPC response envelope mismatch", "INVALID_RESPONSE");
    }
    if (payload.error) {
      throw new RpcRequestError(payload.error.message || "RPC method failed", "RPC_ERROR", payload.error.code);
    }
    if (!("result" in payload)) {
      throw new RpcRequestError("RPC response has no result", "INVALID_RESPONSE");
    }
    return payload.result as T;
  }

  async getChainId(): Promise<ChainId> {
    const value = await this.call<string>("eth_chainId");
    if (!/^0x[0-9a-fA-F]+$/.test(value)) {
      throw new RpcRequestError("Invalid eth_chainId result", "INVALID_RESPONSE");
    }
    const chainId = Number(BigInt(value));
    if (!Number.isSafeInteger(chainId) || chainId <= 0) {
      throw new RpcRequestError("Chain ID is outside the supported safe range", "INVALID_RESPONSE");
    }
    return chainId;
  }

  async getBlockNumber(): Promise<bigint> {
    const value = await this.call<string>("eth_blockNumber");
    if (!/^0x[0-9a-fA-F]+$/.test(value)) {
      throw new RpcRequestError("Invalid eth_blockNumber result", "INVALID_RESPONSE");
    }
    return BigInt(value);
  }

  async getBlockByNumber(block: bigint | "latest"): Promise<{
    number: bigint;
    hash: Hex;
    timestamp: bigint;
  } | null> {
    const tag = block === "latest" ? "latest" : `0x${block.toString(16)}`;
    const result = await this.call<{
      number: string;
      hash: string;
      timestamp: string;
    } | null>("eth_getBlockByNumber", [tag, false]);

    if (result === null) return null;
    if (
      !result ||
      !/^0x[0-9a-fA-F]+$/.test(result.number) ||
      !/^0x[0-9a-fA-F]{64}$/.test(result.hash) ||
      !/^0x[0-9a-fA-F]+$/.test(result.timestamp)
    ) {
      throw new RpcRequestError("Malformed block response", "INVALID_RESPONSE");
    }
    return {
      number: BigInt(result.number),
      hash: result.hash as Hex,
      timestamp: BigInt(result.timestamp),
    };
  }
}
