import { PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { collectPayouts, payoutTouched } from "./jobs/payout.js";
import { listMarkets } from "./jobs/listMarkets.js";
import { allocatable } from "./liquidity.js";
import { market, mockDeps, newKey } from "./testkit.js";

const holder = (tokens: number) => ({ owner: newKey(), tokens });

describe("payoutTouched", () => {
  it("pays delegated holders, largest first, and stops at the reserve", async () => {
    const touched = market({ touched: true });
    const m = mockDeps({ markets: [touched] });
    const [a, b, c] = [holder(100), holder(60), holder(30)];
    m.client.fetchDelegatedHolders.mockResolvedValue([a, b, c]);
    m.client.reserveUsd.mockResolvedValue(120);
    const res = await payoutTouched(m.deps);
    const calls = m.client.payout.mock.calls.map((x) => [x[1], (x[2] as PublicKey).toBase58()]);
    expect(calls).toEqual([
      [100, a.owner.toBase58()],
      [20, b.owner.toBase58()], // reserve runs dry: partial, the rest pays at expiry
    ]);
    expect(res.done).toBe(2);
    expect(res.skipped).toBe(1);
  });

  it("does nothing for untouched or resolved markets and for dry runs", async () => {
    const m = mockDeps({ markets: [market(), market({ touched: true, resolved: true })] });
    await payoutTouched(m.deps);
    expect(m.client.fetchDelegatedHolders).not.toHaveBeenCalled();
    const d = mockDeps({ markets: [market({ touched: true })], config: { dryRun: true } });
    d.client.fetchDelegatedHolders.mockResolvedValue([holder(10)]);
    await payoutTouched(d.deps);
    expect(d.client.payout).not.toHaveBeenCalled();
  });

  it("keeps going when one payout fails", async () => {
    const m = mockDeps({ markets: [market({ touched: true }), market({ touched: true })] });
    m.client.fetchDelegatedHolders.mockResolvedValue([holder(5)]);
    m.client.payout.mockRejectedValueOnce(new Error("boom"));
    const res = await payoutTouched(m.deps);
    expect(res.failed).toBe(1);
    expect(res.done).toBe(1);
  });
});

describe("collectPayouts", () => {
  it("collects only resolved markets with an open ledger", async () => {
    const resolved = market({ touched: true, resolved: true });
    const pending = market({ touched: true });
    const m = mockDeps({ markets: [resolved, pending] });
    m.client.fetchUncollectedPayouts.mockResolvedValue([new PublicKey(resolved.pmMarket), new PublicKey(pending.pmMarket)]);
    const res = await collectPayouts(m.deps);
    expect(m.client.collectPayout).toHaveBeenCalledTimes(1);
    expect(m.client.collectPayout.mock.calls[0]![0].toBase58()).toBe(resolved.pmMarket);
    expect(res.done).toBe(1);
    expect(res.skipped).toBe(1);
  });
});

describe("market creation", () => {
  it("sends a fresh Pyth update with every create", async () => {
    const m = mockDeps({ spot: 150 });
    await listMarkets(m.deps);
    const calls = m.client.createTouchMarket.mock.calls.map((c) => c[0]);
    expect(calls).toHaveLength(4);
    for (const c of calls) expect(c.priceUpdateBase64).toBe("upd-150-1800000000");
  });
});

describe("allocatable", () => {
  it("applies the per-allocation cap and the liquid reserve", async () => {
    const m = mockDeps();
    // value 1000, cap 20% -> 200; reserve 30% -> may spend 700 of 1000 liquid
    expect(await allocatable(m.deps, { tvlUsd: 1000, reserveUsd: 1000 }, 500)).toBe(199.99);
    expect(await allocatable(m.deps, { tvlUsd: 1000, reserveUsd: 1000 }, 60)).toBe(60);
    // 600 liquid of 1000 value: only 300 above the 30% reserve, cap 200 binds
    expect(await allocatable(m.deps, { tvlUsd: 1000, reserveUsd: 600 }, 500)).toBe(199.99);
    // 320 liquid: 20 above the reserve
    expect(await allocatable(m.deps, { tvlUsd: 1000, reserveUsd: 320 }, 100)).toBe(19.99);
  });

  it("passes the amount through when risk limits are not set", async () => {
    const m = mockDeps();
    m.client.fetchRisk.mockResolvedValue(null as never);
    expect(await allocatable(m.deps, { tvlUsd: 1000 }, 500)).toBe(500);
  });
});
