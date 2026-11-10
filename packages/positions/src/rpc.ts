import { PositionsError } from "./errors";

export interface RpcClient {
  call<T>(method: string, params: unknown[]): Promise<T>;
}

export function createRpc(rpcUrl: string, fetchImpl: typeof fetch = fetch): RpcClient {
  let id = 0;
  return {
    async call<T>(method: string, params: unknown[]): Promise<T> {
      let res: Response;
      try {
        res = await fetchImpl(rpcUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
        });
      } catch (cause) {
        throw new PositionsError("RPC_FAILED", `RPC ${method} request failed`, { cause });
      }
      if (!res.ok) throw new PositionsError("RPC_FAILED", `RPC ${method} returned HTTP ${res.status}`);
      let body: { result?: T; error?: { message?: string } };
      try {
        body = (await res.json()) as typeof body;
      } catch (cause) {
        throw new PositionsError("RPC_FAILED", `RPC ${method} returned invalid JSON`, { cause });
      }
      if (body.error) throw new PositionsError("RPC_FAILED", `RPC ${method} error: ${body.error.message ?? "unknown"}`);
      if (body.result === undefined) throw new PositionsError("RPC_FAILED", `RPC ${method} returned no result`);
      return body.result;
    },
  };
}

export function b64ToBytes(b64: string): Uint8Array {
  return Uint8Array.from(Buffer.from(b64, "base64"));
}
