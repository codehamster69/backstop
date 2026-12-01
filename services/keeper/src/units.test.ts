import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";
import { BenchmarksHistory, HermesPrices } from "./hermes.js";
import { nextExpiry } from "./schedule.js";
import { realizedVol } from "./vol.js";

const iso = (ts: number) => new Date(ts * 1000).toISOString();

describe("nextExpiry", () => {
  it("daily: next 08:00Z at least the lead away", () => {
    const now = Date.parse("2026-11-10T13:10:00Z") / 1000;
    expect(iso(nextExpiry(now, "daily", 6 * 3600))).toBe("2026-11-11T08:00:00.000Z");
    const early = Date.parse("2026-11-10T00:30:00Z") / 1000;
    expect(iso(nextExpiry(early, "daily", 6 * 3600))).toBe("2026-11-10T08:00:00.000Z");
    const tooSoon = Date.parse("2026-11-10T04:00:00Z") / 1000; // 4h before: skip to tomorrow
    expect(iso(nextExpiry(tooSoon, "daily", 6 * 3600))).toBe("2026-11-11T08:00:00.000Z");
  });
  it("weekly: Friday 08:00Z", () => {
    const now = Date.parse("2026-11-10T13:10:00Z") / 1000; // Tuesday
    expect(iso(nextExpiry(now, "weekly", 6 * 3600))).toBe("2026-11-13T08:00:00.000Z");
  });
  it("is stable within the same period", () => {
    const a = Date.parse("2026-11-10T13:10:00Z") / 1000;
    expect(nextExpiry(a, "daily", 6 * 3600)).toBe(nextExpiry(a + 3600, "daily", 6 * 3600));
  });
});

describe("realizedVol", () => {
  const series = (step: number) => Array.from({ length: 169 }, (_, i) => 100 * Math.exp(step * (i % 2 ? 1 : -1) * 0.5 + 0 * i));
  it("clamps to [0.3, 2.0]", () => {
    expect(realizedVol(series(0.00001))).toBe(0.3);
    expect(realizedVol(series(0.2))).toBe(2.0);
  });
  it("returns a sensible mid value", () => {
    const v = realizedVol(series(0.01));
    expect(v).toBeGreaterThan(0.3);
    expect(v).toBeLessThan(2.0);
  });
  it("falls back when there is too little data", () => {
    expect(realizedVol([100, 101])).toBe(0.8);
  });
});

describe("loadConfig", () => {
  it("parses env and defaults to a dry run", () => {
    const c = loadConfig({ ASSETS: "SOL,btc", PCT_STEPS: "0.05, 0.1", EXPIRY_SCHEDULE: "weekly", LIQUIDITY_SOURCE: "vault" });
    expect(c).toMatchObject({ assets: ["SOL", "BTC"], pctSteps: [0.05, 0.1], expirySchedule: "weekly", liquiditySource: "vault", dryRun: true, liquidityPerMarketUsdc: 50 });
    expect(loadConfig({ DRY_RUN: "false" }).dryRun).toBe(false);
  });
  it("rejects bad values", () => {
    expect(() => loadConfig({ ASSETS: "DOGE" })).toThrow();
    expect(() => loadConfig({ PCT_STEPS: "5" })).toThrow();
    expect(() => loadConfig({ LIQUIDITY_SOURCE: "x" })).toThrow();
  });
});

describe("Hermes and Benchmarks clients", () => {
  it("parses a Hermes update", async () => {
    const f = (async (url: string) => {
      expect(url).toContain("/v2/updates/price/latest");
      return new Response(JSON.stringify({ binary: { data: ["QUJD"] }, parsed: [{ price: { price: "14950000000", expo: -8, publish_time: 1700 } }] }));
    }) as unknown as typeof fetch;
    const u = await new HermesPrices("https://h.example/", f).latest("SOL");
    expect(u).toEqual({ base64: "QUJD", price: 149.5, publishTime: 1700, source: "hermes" });
  });
  it("returns null for a missing historical update", async () => {
    const f = (async () => new Response("", { status: 404 })) as unknown as typeof fetch;
    expect(await new HermesPrices("https://h.example", f).at("SOL", 5)).toBeNull();
  });
  it("parses Benchmarks candles", async () => {
    const f = (async (url: string, init?: unknown) => {
      expect(url).toContain("/v1/fixed_rate%40200ms/history?symbol=Crypto.SOL%2FUSD");
      expect((init as { headers: unknown }).headers).toMatchObject({ authorization: "Bearer k" });
      return new Response(JSON.stringify({ s: "ok", t: [60], o: [1], h: [3], l: [0.5], c: [2], v: [0] }));
    }) as unknown as typeof fetch;
    expect(await new BenchmarksHistory("https://b.example/v1", f, "k").candles("SOL", 1, 0, 100)).toEqual([{ t: 60, low: 0.5, high: 3, close: 2 }]);
  });
});
