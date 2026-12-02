import { describe, expect, it } from "vitest";
import { catchUp } from "./jobs/catchUp.js";
import { listMarkets, missingRungs } from "./jobs/listMarkets.js";
import { resolveExpired } from "./jobs/resolveExpired.js";
import { settleAndSweep } from "./jobs/settleAndSweep.js";
import { watchTouches } from "./jobs/watchTouches.js";
import { JOBS, tick } from "./tick.js";
import { NOW, market, mockDeps, update } from "./testkit.js";
import { nextExpiry } from "./schedule.js";

const EXPIRY = nextExpiry(NOW, "daily", 6 * 3600);

describe("listMarkets", () => {
  it("creates the full ladder and seeds each market from the wallet", async () => {
    const m = mockDeps({ spot: 150 });
    const res = await listMarkets(m.deps);
    // 2 steps x 2 directions
    expect(m.client.createTouchMarket).toHaveBeenCalledTimes(4);
    expect(m.client.depositLiquidity).toHaveBeenCalledTimes(4);
    expect(res.done).toBe(4);
    const calls = m.client.createTouchMarket.mock.calls.map((c) => c[0]);
    expect(calls.map((c) => `${c.direction}:${c.barrier}`).sort()).toEqual(["down:135", "down:142.5", "up:157.5", "up:165"]);
    for (const c of calls) {
      expect(c.endTs).toBe(EXPIRY);
      expect(c.initialPriceBps).toBeGreaterThanOrEqual(100);
      expect(c.initialPriceBps).toBeLessThanOrEqual(9900);
    }
    // closer barrier is more likely to be touched
    const bps = (d: string, b: number) => calls.find((c) => c.direction === d && c.barrier === b)!.initialPriceBps;
    expect(bps("down", 142.5)).toBeGreaterThan(bps("down", 135));
  });

  it("is a no-op the second time (already done)", async () => {
    const m = mockDeps();
    await listMarkets(m.deps);
    m.client.createTouchMarket.mockClear();
    m.client.depositLiquidity.mockClear();
    const res = await listMarkets(m.deps);
    expect(m.client.createTouchMarket).not.toHaveBeenCalled();
    expect(m.client.depositLiquidity).not.toHaveBeenCalled();
    expect(res.skipped).toBeGreaterThan(0);
  });

  it("does not duplicate rungs after spot drifts", async () => {
    const m = mockDeps({ spot: 150 });
    await listMarkets(m.deps);
    m.client.createTouchMarket.mockClear();
    m.prices.latest.mockResolvedValue(update(153));
    await listMarkets(m.deps);
    expect(m.client.createTouchMarket).not.toHaveBeenCalled();
  });

  it("creates only the missing rungs", () => {
    const rungs = [
      { direction: "down" as const, barrier: 142.5 },
      { direction: "down" as const, barrier: 135 },
      { direction: "up" as const, barrier: 157.5 },
    ];
    const missing = missingRungs(rungs, [market({ direction: "down", barrier: 142 }), market({ direction: "up", barrier: 158 })]);
    expect(missing).toEqual([{ direction: "down", barrier: 135 }]);
  });

  it("uses wide default volatility when history fails, and keeps going", async () => {
    const m = mockDeps();
    m.history.candles.mockRejectedValue(new Error("benchmarks down"));
    await listMarkets(m.deps);
    expect(m.client.createTouchMarket).toHaveBeenCalledTimes(4);
  });

  it("one failing create does not stop the other markets", async () => {
    const m = mockDeps();
    m.client.createTouchMarket.mockRejectedValueOnce(new Error("rpc boom"));
    const res = await listMarkets(m.deps);
    expect(res.failed).toBe(1);
    expect(m.client.createTouchMarket).toHaveBeenCalledTimes(4);
    expect(m.deps.log.error).toHaveBeenCalledWith(expect.stringContaining("failed"), expect.objectContaining({ error: "rpc boom" }));
  });

  it("repairs a created-but-unfunded market on the next run", async () => {
    const m = mockDeps();
    m.client.depositLiquidity.mockRejectedValue(new Error("no usdc"));
    await listMarkets(m.deps);
    expect(m.client.depositLiquidity).toHaveBeenCalledTimes(4); // once per new market, no same-run retry
    m.client.depositLiquidity.mockImplementation(async () => "ok");
    m.client.createTouchMarket.mockClear();
    m.client.depositLiquidity.mockClear();
    await listMarkets(m.deps);
    expect(m.client.createTouchMarket).not.toHaveBeenCalled();
    expect(m.client.depositLiquidity).toHaveBeenCalledTimes(4);
  });

  it("skips seeding when the wallet is short of USDC", async () => {
    const m = mockDeps();
    m.client.walletUsdcBalance.mockResolvedValue(10);
    await listMarkets(m.deps);
    expect(m.client.depositLiquidity).not.toHaveBeenCalled();
    expect(m.deps.log.warn).toHaveBeenCalled();
  });

  it("vault source: starts the epoch if open, then allocates", async () => {
    const m = mockDeps({ config: { liquiditySource: "vault", pctSteps: [0.05] } });
    await listMarkets(m.deps);
    expect(m.client.startEpoch).toHaveBeenCalled();
    expect(m.client.allocate).toHaveBeenCalledTimes(2);
    expect(m.client.depositLiquidity).not.toHaveBeenCalled();
  });

  it("vault source: does not start a live epoch again", async () => {
    const m = mockDeps({ config: { liquiditySource: "vault", pctSteps: [0.05] } });
    m.client.fetchVault.mockResolvedValue({ state: "live", epoch: 1, tvlUsd: 1000 });
    await listMarkets(m.deps);
    expect(m.client.startEpoch).not.toHaveBeenCalled();
    expect(m.client.allocate).toHaveBeenCalledTimes(2);
  });

  it("dry run sends nothing", async () => {
    const m = mockDeps({ config: { dryRun: true } });
    await listMarkets(m.deps);
    expect(m.client.createTouchMarket).not.toHaveBeenCalled();
    expect(m.client.depositLiquidity).not.toHaveBeenCalled();
  });
});

describe("watchTouches", () => {
  it("records a touch when the latest price crosses the barrier", async () => {
    const down = market({ direction: "down", barrier: 140 });
    const up = market({ direction: "up", barrier: 160 });
    const m = mockDeps({ markets: [down, up], spot: 139 });
    const res = await watchTouches(m.deps);
    expect(m.postTouch).toHaveBeenCalledTimes(1);
    expect(m.postTouch.mock.calls[0]![0].toBase58()).toBe(down.address);
    expect(m.postTouch.mock.calls[0]![1]).toEqual(["upd-139-" + NOW]);
    expect(res.done).toBe(1);
  });

  it("touches on equality for both directions", async () => {
    const m = mockDeps({ markets: [market({ barrier: 140 })], spot: 140 });
    await watchTouches(m.deps);
    expect(m.postTouch).toHaveBeenCalledTimes(1);
  });

  it("does nothing when no barrier is crossed, or the market is already touched", async () => {
    const m = mockDeps({ markets: [market({ barrier: 140 }), market({ barrier: 150, touched: true })], spot: 145 });
    await watchTouches(m.deps);
    expect(m.postTouch).not.toHaveBeenCalled();
  });

  it("does not post again if the chain says it is already touched", async () => {
    const mk = market({ barrier: 140 });
    const m = mockDeps({ markets: [mk], spot: 100 });
    await watchTouches(m.deps);
    await watchTouches(m.deps); // second run sees touched on chain via fetchTouchMarket
    expect(m.postTouch).toHaveBeenCalledTimes(1);
  });

  it("a failed post is logged with the market and other markets still run", async () => {
    const a = market({ barrier: 140 });
    const b = market({ barrier: 141 });
    const m = mockDeps({ markets: [a, b], spot: 100 });
    m.postTouch.mockRejectedValueOnce(new Error("simulation failed"));
    const res = await watchTouches(m.deps);
    expect(res.failed).toBe(1);
    expect(res.done).toBe(1);
    expect(m.deps.log.error).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ market: a.address }));
  });

  it("ignores markets outside their window", async () => {
    const m = mockDeps({ markets: [market({ endTs: NOW - 10 }), market({ startTs: NOW + 10 })], spot: 1 });
    await watchTouches(m.deps);
    expect(m.postTouch).not.toHaveBeenCalled();
  });

  it("dry run records nothing", async () => {
    const m = mockDeps({ markets: [market({ barrier: 140 })], spot: 100, config: { dryRun: true } });
    await watchTouches(m.deps);
    expect(m.postTouch).not.toHaveBeenCalled();
  });
});

describe("catchUp", () => {
  const minute = NOW - 1800;

  it("finds a missed wick in 1m history and posts the Hermes update that crosses", async () => {
    const mk = market({ direction: "down", barrier: 140 });
    const m = mockDeps({
      markets: [mk],
      spot: 150,
      candles: [
        { t: minute - 60, low: 148, high: 151, close: 149 },
        { t: minute, low: 139, high: 150, close: 149 },
        { t: minute + 60, low: 147, high: 150, close: 148 },
      ],
    });
    // Only the update at second +17 of the wicking minute is below the barrier.
    m.prices.at.mockImplementation(async (_a: string, ts: number) => update(ts === minute + 17 ? 139.5 : 148, ts));
    const res = await catchUp(m.deps);
    expect(m.postTouch).toHaveBeenCalledTimes(1);
    expect(m.postTouch.mock.calls[0]![1]).toEqual([`upd-139.5-${minute + 17}`]);
    expect(res.done).toBe(1);
  });

  it("covers the grace period after the window ended", async () => {
    const mk = market({ direction: "up", barrier: 160, endTs: NOW - 100 });
    const m = mockDeps({ markets: [mk], candles: [{ t: NOW - 400, low: 150, high: 161, close: 155 }] });
    m.prices.at.mockImplementation(async (_a: string, ts: number) => update(161, ts));
    await catchUp(m.deps);
    expect(m.postTouch).toHaveBeenCalledTimes(1);
  });

  it("ignores markets past their grace period", async () => {
    const mk = market({ endTs: NOW - 5000 });
    const m = mockDeps({ markets: [mk], candles: [{ t: NOW - 6000, low: 1, high: 1, close: 1 }] });
    await catchUp(m.deps);
    expect(m.history.candles).not.toHaveBeenCalled();
  });

  it("posts nothing when history never reaches the barrier, and remembers the scan point", async () => {
    const mk = market({ barrier: 100 });
    const m = mockDeps({ markets: [mk], candles: [{ t: minute, low: 139, high: 150, close: 149 }] });
    await catchUp(m.deps);
    expect(m.postTouch).not.toHaveBeenCalled();
    expect(m.deps.state.scanned.get(mk.address)).toBeGreaterThan(mk.startTs);
    expect(m.prices.at).not.toHaveBeenCalled();
  });

  it("does not post when the candle crossed but no Hermes update does", async () => {
    const mk = market({ barrier: 140 });
    const m = mockDeps({ markets: [mk], candles: [{ t: minute, low: 139, high: 150, close: 149 }] });
    m.prices.at.mockImplementation(async (_a: string, ts: number) => update(149, ts));
    await catchUp(m.deps);
    expect(m.postTouch).not.toHaveBeenCalled();
    expect(m.deps.log.warn).toHaveBeenCalled();
  });

  it("skips markets already touched on chain", async () => {
    const mk = market({ barrier: 140 });
    const m = mockDeps({ markets: [mk], candles: [{ t: minute, low: 1, high: 150, close: 149 }] });
    m.prices.at.mockImplementation(async (_a: string, ts: number) => update(100, ts));
    m.client.fetchTouchMarket.mockResolvedValue({ touched: true, resolved: false });
    await catchUp(m.deps);
    expect(m.postTouch).not.toHaveBeenCalled();
  });
});

describe("resolveExpired", () => {
  it("resolves a touched market right at expiry and an untouched one after grace", async () => {
    const touched = market({ endTs: NOW - 1, touched: true });
    const lapsed = market({ endTs: NOW - 601 });
    const m = mockDeps({ markets: [touched, lapsed] });
    const res = await resolveExpired(m.deps);
    expect(m.client.resolve).toHaveBeenCalledTimes(2);
    expect(res.done).toBe(2);
  });

  it("waits during grace for an untouched market, and for markets still running", async () => {
    const m = mockDeps({ markets: [market({ endTs: NOW - 100 }), market({ endTs: NOW + 100, touched: true })] });
    await resolveExpired(m.deps);
    expect(m.client.resolve).not.toHaveBeenCalled();
  });

  it("skips markets that are already resolved", async () => {
    const m = mockDeps({ markets: [market({ endTs: NOW - 9999, resolved: true })] });
    await resolveExpired(m.deps);
    expect(m.client.resolve).not.toHaveBeenCalled();
  });

  it("a failed resolve is logged and the rest still run", async () => {
    const a = market({ endTs: NOW - 9999 });
    const b = market({ endTs: NOW - 9999 });
    const m = mockDeps({ markets: [a, b] });
    m.client.resolve.mockRejectedValueOnce(new Error("boom"));
    const res = await resolveExpired(m.deps);
    expect(res.failed).toBe(1);
    expect(res.done).toBe(1);
  });
});

describe("settleAndSweep", () => {
  it("sweeps fees above 1 USDC only", async () => {
    const m = mockDeps();
    m.client.feeBalanceUsd.mockResolvedValue(1);
    await settleAndSweep(m.deps);
    expect(m.client.sweepFees).not.toHaveBeenCalled();
    m.client.feeBalanceUsd.mockResolvedValue(1.5);
    await settleAndSweep(m.deps);
    expect(m.client.sweepFees).toHaveBeenCalledTimes(1);
  });

  it("wallet source never touches the vault", async () => {
    const m = mockDeps({ markets: [market({ resolved: true, endTs: NOW - 100 })] });
    await settleAndSweep(m.deps);
    expect(m.client.settle).not.toHaveBeenCalled();
    expect(m.client.fetchVault).not.toHaveBeenCalled();
  });

  it("vault source: settles unsettled allocations, skips settled ones, ends the epoch", async () => {
    const a = market({ resolved: true, endTs: NOW - 100 });
    const b = market({ resolved: true, endTs: NOW - 100 });
    const m = mockDeps({ markets: [a, b], config: { liquiditySource: "vault" } });
    m.client.fetchVault.mockResolvedValue({ state: "live", epoch: 3, tvlUsd: 10 });
    (m.client as Record<string, unknown>).fetchAllocation = async (pm: { toBase58(): string }) => ({ settled: pm.toBase58() === b.pmMarket });
    await settleAndSweep(m.deps);
    expect(m.client.settle).toHaveBeenCalledTimes(1);
    expect(m.client.endEpoch).toHaveBeenCalledTimes(1);
  });

  it("vault source: sweeps fees before ending the epoch", async () => {
    const m = mockDeps({ markets: [market({ resolved: true, endTs: NOW - 100 })], config: { liquiditySource: "vault" } });
    m.client.fetchVault.mockResolvedValue({ state: "live", epoch: 3, tvlUsd: 10 });
    m.client.feeBalanceUsd.mockResolvedValue(5);
    const order: string[] = [];
    m.client.sweepFees.mockImplementation(async () => (order.push("sweep"), "s"));
    m.client.endEpoch.mockImplementation(async () => (order.push("end"), "e"));
    await settleAndSweep(m.deps);
    expect(order).toEqual(["sweep", "end"]);
  });

  it("vault source: does not end the epoch while a market is unresolved", async () => {
    const m = mockDeps({ markets: [market()], config: { liquiditySource: "vault" } });
    m.client.fetchVault.mockResolvedValue({ state: "live", epoch: 3, tvlUsd: 10 });
    await settleAndSweep(m.deps);
    expect(m.client.endEpoch).not.toHaveBeenCalled();
  });

  it("vault source: does nothing to an Open vault", async () => {
    const m = mockDeps({ config: { liquiditySource: "vault" } });
    await settleAndSweep(m.deps);
    expect(m.client.endEpoch).not.toHaveBeenCalled();
  });
});

describe("tick", () => {
  it("runs all jobs even when one crashes", async () => {
    const m = mockDeps();
    m.client.fetchTouchMarkets.mockRejectedValueOnce(new Error("rpc down")); // listMarkets' first read
    const results = await tick(m.deps);
    expect(results.map((r) => r.job)).toHaveLength(JOBS.length);
    expect(results.some((r) => r.failed > 0)).toBe(true);
    expect(m.client.fetchConfig).toHaveBeenCalled(); // later jobs still ran
  });
});
