import { describe, expect, it } from "vitest";
import { allowed } from "./rpcProxy";
import { rpcEndpoint, rpcWsEndpoint } from "./config";

describe("browser RPC proxy", () => {
  it("allows reads and sends, refuses anything else", () => {
    expect(allowed({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [] })).toBe(true);
    expect(allowed([{ method: "getMultipleAccounts" }, { method: "sendTransaction" }])).toBe(true);
    expect(allowed({ method: "requestAirdrop" })).toBe(false);
    expect(allowed([])).toBe(false);
    expect(allowed("x")).toBe(false);
  });
  it("resolves a same-site path, and keeps full URLs as they are", () => {
    expect(rpcEndpoint("https://rpc.example")).toBe("https://rpc.example");
    expect(rpcEndpoint("/api/rpc")).toBe("https://api.devnet.solana.com"); // no window in tests: server fallback
    expect(rpcWsEndpoint("/api/rpc")).toBe("wss://api.devnet.solana.com");
    expect(rpcWsEndpoint("https://rpc.example")).toBeUndefined();
  });
});

import { lacksHistory } from "./rpcProxy";
describe("lacksHistory", () => {
  it("detects the no-history error, single and batch", () => {
    expect(lacksHistory('{"jsonrpc":"2.0","error":{"code":-32011,"message":"x"},"id":1}')).toBe(true);
    expect(lacksHistory('[{"result":1},{"error":{"code":-32011}}]')).toBe(true);
    expect(lacksHistory('{"result":[]}')).toBe(false);
    expect(lacksHistory("nope")).toBe(false);
  });
});
