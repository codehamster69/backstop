import { describe, expect, it, vi } from "vitest";
import { catchUp } from "./jobs/catchUp.js";
import { listMarkets } from "./jobs/listMarkets.js";
import { HealthTracker, snapshot } from "./health.js";
import { listingTargets, nextExpiry } from "./schedule.js";
import { loadConfig } from "./config.js";
import { tick } from "./tick.js";
import { NOW, market, mockDeps, update } from "./testkit.js";

const LEAD = 6 * 3600;
const GRID = nextExpiry(NOW, "daily", LEAD);
const cfg = (over = {}) => ({ expirySchedule: "daily" as const, dailyAhead: 2, weeklyPctSteps: [] as number[], minLeadSecs: LEAD, ...over });

describe("listingTargets", () => {
  it("lists dailyAhead consecutive daily expiries", () => {
    const t = listingTargets(NOW, cfg(), [0.1]);
    expect(t).toHaveLength(2);
    expect(t[1]!.endTs - t[0]!.endTs).toBe(86_400);
    expect(t[0]!.endTs).toBe(nextExpiry(NOW, "daily", LEAD));
  });
  it("adds the Friday weekly set, merging when Friday is also a daily expiry", () => {
    const t = listingTargets(NOW, cfg({ dailyAhead: 7, weeklyPctSteps: [0.15, 0.25] }), [0.05, 0.1]);
    const friday = nextExpiry(NOW, "weekly", LEAD);
    expect(t.find((x) => x.endTs === friday)!.pctSteps).toEqual([0.05, 0.1, 0.15, 0.25]);
    expect(t.filter((x) => x.endTs !== friday).every((x) => x.pctSteps.length === 2)).toBe(true);
    expect(new Set(t.map((x) => x.endTs)).size).toBe(t.length);
  });
  it("weekly-only schedule lists one Friday", () => {
    expect(listingTargets(NOW, cfg({ expirySchedule: "weekly" }), [0.1])).toHaveLength(1);
  });
});

describe("config", () => {
  it("parses per-asset and weekly steps and rejects bad ones", () => {
    const c = loadConfig({ ASSETS: "SOL,BTC", PCT_STEPS_BTC: "0.1", WEEKLY_PCT_STEPS: "0.15,0.25", DAILY_AHEAD: "2" });
    expect(c.assetPctSteps).toEqual({ BTC: [0.1] });
    expect(c.weeklyPctSteps).toEqual([0.15, 0.25]);
    expect(c.dailyAhead).toBe(2);
    expect(() => loadConfig({ WEEKLY_PCT_STEPS: "1.5" })).toThrow();
    expect(() => loadConfig({ DAILY_AHEAD: "0" })).toThrow();
  });
});

describe("listMarkets with a rolling schedule", () => {
  it("creates the live day and the next day, and nothing more on a second run", async () => {
    const m = mockDeps({ config: { dailyAhead: 2, pctSteps: [0.1] } });
    await listMarkets(m.deps);
    expect(m.markets).toHaveLength(4); // 2 expiries x down/up
    expect(new Set(m.markets.map((x) => x.endTs)).size).toBe(2);
    await listMarkets(m.deps);
    expect(m.markets).toHaveLength(4);
  });
  it("uses the per-asset override and lists the weekly set for every asset", async () => {
    const m = mockDeps({ config: { assets: ["SOL"], pctSteps: [0.05, 0.1], weeklyPctSteps: [0.25], expirySchedule: "weekly" } });
    await listMarkets(m.deps);
    expect(m.markets).toHaveLength(6); // 0.05, 0.10, 0.25 both ways, one Friday
  });
});

describe("restart safety", () => {
  const minute = NOW - 1800;
  const wick = [{ t: minute, low: 139, high: 150, close: 149 }];

  it("a fresh process (empty scan state) still finds the touch that happened while it was down", async () => {
    const mk = market({ direction: "down", barrier: 140 });
    const m = mockDeps({ markets: [mk], candles: wick });
    m.prices.at.mockImplementation(async (_a: string, ts: number) => update(ts === minute + 9 ? 139 : 150, ts));
    // First process scanned past the wick-free part and died; its memory is gone.
    m.deps.state.scanned.set(mk.address, NOW - 60);
    m.deps.state.scanned.clear(); // what a restart (or the 10-minute rescan) does
    await catchUp(m.deps);
    expect(m.postTouch).toHaveBeenCalledTimes(1);
  });

  it("a restart between the wick and the post does not double-post", async () => {
    const mk = market({ direction: "down", barrier: 140 });
    const m = mockDeps({ markets: [mk], candles: wick });
    m.prices.at.mockImplementation(async (_a: string, ts: number) => update(ts === minute + 9 ? 139 : 150, ts));
    await catchUp(m.deps);
    m.deps.state.scanned.clear();
    mk.touched = true; // chain now says touched
    await catchUp(m.deps);
    expect(m.postTouch).toHaveBeenCalledTimes(1);
  });
});

describe("health", () => {
  it("tracks failed ticks, touches and resolutions, and degrades after three failures in a row", async () => {
    const m = mockDeps();
    const h = new HealthTracker(NOW);
    m.deps.state.health = h;
    m.client.fetchTouchMarkets!.mockRejectedValue(new Error("rpc down"));
    for (let i = 0; i < 3; i++) await tick(m.deps);
    expect(h.failedTicksInARow).toBe(3);
    expect(h.lastError?.message).toContain("rpc down");
    expect(m.deps.log.error).toHaveBeenCalledWith("ALERT", expect.anything());
    const snap = await snapshot({ tracker: h, client: m.deps.client, walletAddress: "w", version: "t", dryRun: false, now: () => NOW, log: m.deps.log });
    expect(snap.status).toBe("degraded");
    expect(snap.alerts.join()).toContain("3 failed ticks");
    m.client.fetchTouchMarkets!.mockResolvedValue([]);
    await tick(m.deps);
    expect(h.failedTicksInARow).toBe(0);
  });

  it("flags low SOL and records the last touch", async () => {
    const mk = market({ direction: "down", barrier: 140 });
    const m = mockDeps({ markets: [mk], spot: 139 });
    m.client.walletSolBalance!.mockResolvedValue(0.1);
    const h = new HealthTracker(NOW);
    m.deps.state.health = h;
    await tick(m.deps);
    expect(h.lastTouch?.market).toBe(mk.address);
    const snap = await snapshot({ tracker: h, client: m.deps.client, walletAddress: "w", version: "t", dryRun: false, now: () => NOW, log: m.deps.log });
    expect(snap.alerts.join()).toContain("low on SOL");
    expect(snap.wallet.sol).toBe(0.1);
  });
});

describe("vault just-in-time funding", () => {
  const vaultCfg = { liquiditySource: "vault" as const };
  it("waits while an earlier day is unsettled, then funds once it is", async () => {
    const old = market({ endTs: GRID - 86_400, resolved: true });
    const next = market({ endTs: GRID, liquidityUsd: 0 });
    const m = mockDeps({ markets: [old, next], config: vaultCfg });
    m.client.fetchAllocation = vi.fn(async () => ({ settled: false }));
    (m.deps.client as { fetchAllocation?: unknown }).fetchAllocation = m.client.fetchAllocation;
    const funded = () => m.client.allocate.mock.calls.map((c) => c[0].toBase58());
    await listMarkets(m.deps);
    expect(funded()).not.toContain(next.pmMarket);
    m.client.fetchAllocation.mockResolvedValue({ settled: true });
    await listMarkets(m.deps);
    expect(funded()).toContain(next.pmMarket);
  });
  it("funds only the earliest unresolved expiry", async () => {
    const a = market({ endTs: GRID, liquidityUsd: 0 });
    const b = market({ endTs: GRID + 86_400, liquidityUsd: 0 });
    const m = mockDeps({ markets: [a, b], config: vaultCfg });
    await listMarkets(m.deps);
    const funded = m.client.allocate.mock.calls.map((c) => c[0].toBase58());
    expect(funded).toContain(a.pmMarket);
    expect(funded).not.toContain(b.pmMarket);
  });
  it("a short off-grid test market does not block the day's funding", async () => {
    const test = market({ endTs: NOW + 1800 });
    const day = market({ endTs: nextExpiry(NOW, "daily", LEAD), liquidityUsd: 0 });
    const m = mockDeps({ markets: [test, day], config: vaultCfg });
    await listMarkets(m.deps);
    expect(m.client.allocate.mock.calls.map((c) => c[0].toBase58())).toContain(day.pmMarket);
  });
  it("sizes by distance from spot", async () => {
    const near = market({ barrier: 142.5, liquidityUsd: 0, endTs: GRID }); // 5% from 150
    const far = market({ barrier: 135, liquidityUsd: 0, endTs: GRID }); // 10%
    const m = mockDeps({ markets: [near, far], config: { ...vaultCfg, liquidityByPct: { 0.05: 60, 0.1: 25 } } });
    await listMarkets(m.deps);
    const by = Object.fromEntries(m.client.allocate.mock.calls.map((c) => [c[0].toBase58(), c[1]]));
    expect(by[near.pmMarket]).toBe(60);
    expect(by[far.pmMarket]).toBe(25);
  });
  it("weekly lines use the wallet, not the vault", async () => {
    const friday = nextExpiry(NOW, "weekly", LEAD);
    const wk = market({ barrier: 112.5, endTs: friday, liquidityUsd: 0 }); // 25% below 150
    const m = mockDeps({ markets: [wk], config: { ...vaultCfg, weeklyPctSteps: [0.15, 0.25], pctSteps: [0.05, 0.1] } });
    await listMarkets(m.deps);
    const pms = (f: { mock: { calls: unknown[][] } }) => f.mock.calls.map((c) => (c[0] as { toBase58(): string }).toBase58());
    expect(pms(m.client.depositLiquidity as never)).toContain(wk.pmMarket);
    expect(pms(m.client.allocate as never)).not.toContain(wk.pmMarket);
  });
});
