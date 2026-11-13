import { describe, expect, it } from "vitest";
import { demoLine, isDemoLine } from "./jobs/demoLine.js";
import { listMarkets } from "./jobs/listMarkets.js";
import { NOW, market, mockDeps } from "./testkit.js";

const on = { demoLineMinutes: 120 };

describe("demoLine", () => {
  it("does nothing when off", async () => {
    const m = mockDeps({ spot: 100 });
    await demoLine(m.deps);
    expect(m.client.createTouchMarket).not.toHaveBeenCalled();
  });

  it("creates one 2h SOL down line 0.3% under spot and seeds it from the wallet", async () => {
    const m = mockDeps({ spot: 100, config: on });
    const res = await demoLine(m.deps);
    expect(res.done).toBe(1);
    const c = m.client.createTouchMarket.mock.calls[0]![0];
    expect(c.direction).toBe("down");
    expect(c.barrier).toBeCloseTo(99.7, 1);
    expect(c.endTs).toBeGreaterThanOrEqual(NOW + 7200);
    expect(c.endTs % 900).toBe(0);
    expect(m.client.depositLiquidity).toHaveBeenCalledTimes(1);
  });

  it("is a no-op while a demo line has 40+ minutes left, and rolls a new one after", async () => {
    const m = mockDeps({ spot: 100, config: on, markets: [market({ endTs: NOW + 3000, barrier: 99.7 })] });
    await demoLine(m.deps);
    expect(m.client.createTouchMarket).not.toHaveBeenCalled();
    const m2 = mockDeps({ spot: 100, config: on, markets: [market({ endTs: NOW + 1200, barrier: 99.7 })] });
    await demoLine(m2.deps);
    expect(m2.client.createTouchMarket).toHaveBeenCalledTimes(1);
  });

  it("waits out the cooldown after a demo line was opened, even if it already touched", async () => {
    const touched = market({ endTs: NOW + 3000, barrier: 99.7, touched: true, startTs: NOW - 3600 });
    const m = mockDeps({ spot: 100, config: { ...on, demoLineCooldownMinutes: 240 }, markets: [touched] });
    await demoLine(m.deps);
    expect(m.client.createTouchMarket).not.toHaveBeenCalled();
    const old = market({ endTs: NOW - 100, barrier: 99.7, touched: true, resolved: true, startTs: NOW - 5 * 3600 });
    const m2 = mockDeps({ spot: 100, config: { ...on, demoLineCooldownMinutes: 240 }, markets: [old] });
    await demoLine(m2.deps);
    expect(m2.client.createTouchMarket).toHaveBeenCalledTimes(1);
  });

  it("is not mistaken for a scheduled line, and the repair loop leaves it alone", async () => {
    expect(isDemoLine(on, { asset: "SOL", endTs: NOW + 3000 })).toBe(true);
    expect(isDemoLine(on, { asset: "SOL", endTs: Math.floor(NOW / 86400) * 86400 + 8 * 3600 })).toBe(false);
    const m = mockDeps({ spot: 100, config: on, markets: [market({ endTs: NOW + 3000, liquidityUsd: 0 })] });
    await listMarkets(m.deps);
    // only the scheduled ladder is created; the unfunded demo line is not seeded by the repair loop
    const seededPm = m.client.depositLiquidity.mock.calls.map((c) => String(c[0]));
    expect(seededPm.some((a) => a === m.markets[0]!.pmMarket)).toBe(false);
  });
});

describe("faucet refill", () => {
  it("asks the faucet once an hour when the wallet cannot seed the demo line", async () => {
    const m = mockDeps({ spot: 100, config: { ...on, musdcFaucetUrl: "https://faucet.test/api" } });
    m.deps.walletAddress = "Wallet111";
    m.client.walletUsdcBalance.mockResolvedValueOnce(5).mockResolvedValue(1000);
    const calls: unknown[] = [];
    const orig = globalThis.fetch;
    globalThis.fetch = (async (u: string, i: { body: string }) => (calls.push([u, i.body]), { status: 200 })) as never;
    try {
      await demoLine(m.deps);
      expect(calls).toHaveLength(1);
      expect(m.client.depositLiquidity).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.fetch = orig;
    }
  });
});
