import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PublicKey } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { HermesPrices, FEED_HEX, BenchmarksHistory, isUnavailable } from "./hermes.js";
import { FailoverPrices, OnChainPrices, decodePriceUpdateV2, feedAccount } from "./prices.js";
import { rpcFailover, rpcLabel, rpcUrlsFromEnv } from "./rpc.js";
import { UptimeLog } from "./uptime.js";

const log = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() });
const ok = (body = "{}") => new Response(body, { status: 200 });

describe("rpcFailover", () => {
  const A = "https://primary.example/?api_key=secret";
  const B = "https://api.devnet.solana.com";

  it("moves to the next RPC on 429 and retries the same request there", async () => {
    const f = vi.fn(async (url: string) => (url === A ? new Response("", { status: 429 }) : ok('{"result":1}')));
    const switches: unknown[] = [];
    const rpc = rpcFailover([A, B], { fetchFn: f as never, onSwitch: (s) => switches.push(s) });
    const res = await rpc.fetch("ignored", { method: "POST", body: "{}" });
    expect(await res.text()).toBe('{"result":1}');
    expect(f.mock.calls.map((c) => c[0])).toEqual([A, B]);
    expect(rpc.state.current).toBe(1);
    expect(switches).toEqual([{ from: "primary.example", to: "api.devnet.solana.com", reason: "HTTP 429" }]);
    // Sticky: the next request goes straight to the fallback.
    await rpc.fetch("ignored", {});
    expect(f.mock.calls[2]![0]).toBe(B);
  });

  it("fails over on 5xx and on network errors", async () => {
    const f = vi.fn().mockResolvedValueOnce(new Response("", { status: 503 })).mockRejectedValueOnce(new Error("ECONNRESET")).mockResolvedValue(ok());
    const rpc = rpcFailover([A, B], { fetchFn: f as never });
    // A answers 503, B drops the connection: one pass over the list, then the error goes to web3.js (which retries).
    await expect(rpc.fetch("x", {})).rejects.toThrow("ECONNRESET");
    expect(rpc.state.failovers).toBe(2);
    expect(rpc.state.lastSwitch?.reason).toMatch(/network: ECONNRESET/);
    expect(await rpc.fetch("x", {})).toBeInstanceOf(Response);
    expect(f).toHaveBeenCalledTimes(3);
  });

  it("fails over on timeout", async () => {
    const f = vi.fn((url: string, init: RequestInit) =>
      url === A
        ? new Promise<Response>((_, rej) => init.signal!.addEventListener("abort", () => rej(new Error("aborted"))))
        : Promise.resolve(ok()),
    );
    const rpc = rpcFailover([A, B], { fetchFn: f as never, timeoutMs: 20 });
    await rpc.fetch("x", {});
    expect(rpc.state.lastSwitch?.reason).toBe("timeout 20ms");
    expect(rpc.state.current).toBe(1);
  });

  it("goes back to the primary after the retry window", async () => {
    let t = 1000;
    const f = vi.fn().mockResolvedValueOnce(new Response("", { status: 429 })).mockResolvedValue(ok());
    const rpc = rpcFailover([A, B], { fetchFn: f as never, now: () => t, primaryRetrySecs: 300 });
    await rpc.fetch("x", {});
    expect(rpc.state.current).toBe(1);
    t += 301;
    await rpc.fetch("x", {});
    expect(rpc.state.current).toBe(0);
    expect(f.mock.calls[2]![0]).toBe(A);
  });

  it("returns the last answer when every endpoint refuses", async () => {
    const f = vi.fn(async () => new Response("", { status: 429 }));
    const rpc = rpcFailover([A, B], { fetchFn: f as never });
    expect((await rpc.fetch("x", {})).status).toBe(429);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("routes a method the primary refuses (scan aborted) to the fallback, leaving other methods on the primary", async () => {
    const aborted = JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32012, message: "scan aborted" } });
    const f = vi.fn(async (url: string, init: RequestInit) =>
      url === A && String(init.body).includes("getProgramAccounts") ? new Response(aborted, { status: 200 }) : ok(`{"from":"${url === A ? "A" : "B"}"}`),
    );
    const rpc = rpcFailover([A, B], { fetchFn: f as never });
    const gpa = { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getProgramAccounts", params: [] }) };
    const bal = { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "getBalance", params: [] }) };
    expect(await (await rpc.fetch("x", gpa)).text()).toBe('{"from":"B"}');
    expect(rpc.state.current).toBe(0);
    expect(await (await rpc.fetch("x", bal)).text()).toBe('{"from":"A"}');
    // Next scan skips A entirely.
    const calls = f.mock.calls.length;
    expect(await (await rpc.fetch("x", gpa)).text()).toBe('{"from":"B"}');
    expect(f.mock.calls.slice(calls).map((c) => c[0])).toEqual([B]);
  });

  it("hands back an unread body after checking it, so the caller can read it once (FN02 'Body already been read')", async () => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, result: { value: 5 } });
    const f = vi.fn(async () => new Response(body, { status: 200, headers: { "content-type": "application/json" } }));
    const rpc = rpcFailover([A, B], { fetchFn: f as never });
    const res = await rpc.fetch("x", { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getBalance", params: [] }) });
    expect(res.bodyUsed).toBe(false);
    expect(await res.json()).toEqual({ jsonrpc: "2.0", id: 1, result: { value: 5 } });
    // A large result and a body-less status pass through as well.
    const big = "x".repeat(10_000);
    const g = vi.fn(async (_u: string, init: RequestInit) => (String(init.body).includes("big") ? new Response(big, { status: 200 }) : new Response(null, { status: 204 })));
    const rpc2 = rpcFailover([A, B], { fetchFn: g as never });
    expect(await (await rpc2.fetch("x", { method: "POST", body: '{"method":"big"}' })).text()).toBe(big);
    expect((await rpc2.fetch("x", { method: "POST", body: '{"method":"none"}' })).status).toBe(204);
  });

  it("never exposes the query string (API key) in labels", () => {
    expect(rpcLabel(A)).toBe("primary.example");
    expect(rpcUrlsFromEnv({ RPC_URLS: `${A}, ${B}` })).toEqual([A, B]);
    expect(rpcUrlsFromEnv({ NEXT_PUBLIC_RPC_URL: A })).toEqual([A]);
    expect(rpcUrlsFromEnv({})).toEqual([B]);
  });
});

/** A PriceUpdateV2 account body as the receiver writes it (Full verification). */
function priceAccount(asset: "SOL" | "BTC", price: bigint, expo: number, publishTime: number, level = 1): Uint8Array {
  const parts: Buffer[] = [Buffer.alloc(8), Buffer.alloc(32), Buffer.from([level])];
  if (level === 0) parts.push(Buffer.from([3]));
  const m = Buffer.alloc(32 + 8 + 8 + 4 + 8 + 8 + 8 + 8);
  Buffer.from(FEED_HEX[asset], "hex").copy(m, 0);
  m.writeBigInt64LE(price, 32);
  m.writeBigUInt64LE(5000000n, 40);
  m.writeInt32LE(expo, 48);
  m.writeBigInt64LE(BigInt(publishTime), 52);
  parts.push(m, Buffer.alloc(8));
  return Buffer.concat(parts);
}
const RECEIVER = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");

describe("OnChainPrices", () => {
  it("derives the sponsored feed address checked on devnet", () => {
    expect(feedAccount("SOL").toBase58()).toBe("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE");
  });

  it("decodes a fresh, fully verified account and returns it as the price account", async () => {
    const data = priceAccount("SOL", 7345404849n, -8, 990);
    expect(decodePriceUpdateV2(data)).toMatchObject({ verified: true, feedHex: FEED_HEX.SOL, price: 73.45404849, publishTime: 990 });
    const src = new OnChainPrices(async () => ({ owner: RECEIVER, data }), () => 1000);
    const u = await src.latest("SOL");
    expect(u).toMatchObject({ base64: "", account: feedAccount("SOL").toBase58(), price: 73.45404849, publishTime: 990 });
  });

  it("reports a stale, partial or foreign account as unavailable", async () => {
    const stale = new OnChainPrices(async () => ({ owner: RECEIVER, data: priceAccount("BTC", 1n, 0, 0) }), () => 374778);
    await expect(stale.latest("BTC")).rejects.toSatisfy(isUnavailable);
    const partial = new OnChainPrices(async () => ({ owner: RECEIVER, data: priceAccount("SOL", 1n, 0, 1000, 0) }), () => 1000);
    await expect(partial.latest("SOL")).rejects.toThrow(/not a fully verified/);
    const foreign = new OnChainPrices(async () => ({ owner: PublicKey.default, data: priceAccount("SOL", 1n, 0, 1000) }), () => 1000);
    await expect(foreign.latest("SOL")).rejects.toThrow(/unexpected owner/);
    const missing = new OnChainPrices(async () => null, () => 1000);
    await expect(missing.latest("SOL")).rejects.toSatisfy(isUnavailable);
  });
});

describe("Hermes key refused", () => {
  for (const status of [401, 403]) {
    it(`treats ${status} as unavailable without retrying`, async () => {
      const f = vi.fn(async () => new Response("unauthorized", { status }));
      await expect(new HermesPrices("https://hermes.example", f as never, "k").latest("SOL")).rejects.toSatisfy(isUnavailable);
      await expect(new BenchmarksHistory("https://hist.example", f as never, "k").candles("SOL", 1, 0, 60)).rejects.toSatisfy(isUnavailable);
      expect(f).toHaveBeenCalledTimes(2);
    });
  }

  it("still retries a 429 and fails it as an error", async () => {
    const f = vi.fn(async () => new Response("", { status: 429, statusText: "Too Many Requests" }));
    const e = await new HermesPrices("https://hermes.example", f as never).latest("SOL").catch((x) => x);
    expect(isUnavailable(e)).toBe(false);
    expect(f).toHaveBeenCalledTimes(3);
  });
});

describe("FailoverPrices", () => {
  const upd = (price: number) => ({ base64: "b64", price, publishTime: 1 });

  it("serves from Hermes when it works, falls through to on-chain on 403 or 429, and logs the switch", async () => {
    const hermes = { latest: vi.fn(), at: vi.fn() };
    const chain = { latest: vi.fn(async () => ({ ...upd(73), base64: "", account: "acct" })), at: vi.fn(async () => null) };
    const l = log();
    const p = new FailoverPrices([{ name: "hermes", source: hermes }, { name: "pyth-onchain", source: chain }], l);

    hermes.latest.mockResolvedValueOnce(upd(74));
    expect(await p.latest("SOL")).toMatchObject({ source: "hermes", price: 74 });

    const f403 = vi.fn(async () => new Response("", { status: 403 }));
    hermes.latest.mockImplementationOnce(() => new HermesPrices("https://h", f403 as never, "k").latest("SOL"));
    expect(await p.latest("SOL")).toMatchObject({ source: "pyth-onchain", account: "acct" });
    expect(l.info).toHaveBeenLastCalledWith("price source", expect.objectContaining({ asset: "SOL", source: "pyth-onchain" }));

    hermes.latest.mockRejectedValueOnce(new Error("GET /v2/updates/price/latest failed: 429 Too Many Requests"));
    expect(await p.latest("SOL")).toMatchObject({ source: "pyth-onchain" });
    expect(p.status.servedBy.SOL).toBe("pyth-onchain");
  });

  it("throws unavailable when every source is only unavailable (so jobs skip, not fail)", async () => {
    const a = { latest: vi.fn(async () => Promise.reject(Object.assign(new Error("403"), { unavailable: true }))), at: vi.fn() };
    const p = new FailoverPrices([{ name: "a", source: a }, { name: "b", source: a }], log());
    await expect(p.latest("BTC")).rejects.toSatisfy(isUnavailable);
    expect(p.status.servedBy.BTC).toBeNull();
  });
});

describe("UptimeLog", () => {
  it("counts ticks, failed ticks and the longest gap from the window start, and persists", () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "uptime-")), "u.json");
    const u = new UptimeLog(1000, file);
    u.recordTick(1600, false); // 600 s gap from the start
    u.recordTick(1620, true);
    u.recordTick(1640, false);
    expect(u.data).toMatchObject({ ticks: 3, failedTicks: 1, longestGap: { secs: 600, from: 1000, to: 1600 } });
    // A restart reads the file back; the redeploy downtime becomes the longest gap.
    const again = new UptimeLog(1000, file);
    again.recordTick(2640, false);
    expect(again.data).toMatchObject({ ticks: 4, longestGap: { secs: 1000, from: 1640, to: 2640 } });
    expect(again.longestGapNow(5000)).toEqual({ secs: 2360, from: 2640, to: 5000 });
  });

  it("measures SOL burn per day without counting top-ups", () => {
    const u = new UptimeLog(0);
    u.recordSol(0, 6.0);
    u.recordSol(3600, 5.9);
    u.recordSol(5400, 8.9); // top-up
    u.recordSol(7200, 8.8);
    const r = u.runway(7200)!;
    expect(r.burnPerDay).toBeCloseTo((0.2 / 7200) * 86400, 6);
    expect(r.runwayDays).toBeCloseTo(8.8 / r.burnPerDay!, 6);
    expect(new UptimeLog(0).runway(0)).toBeNull();
  });
});
