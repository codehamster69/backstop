import { describe, expect, it } from "vitest";
import { PublicKey } from "@solana/web3.js";
import type { TouchMarketView } from "@backstop/core";
import { barrierDistance, nextDailyExpiry, pickRenewalMarket, planBudgetUsd, planPda, renewalsLeft, type PlanView } from "./plan";

const T0 = 1_800_000_000; // 08:00 UTC
const DAY = 86_400;

const plan = (p: Partial<PlanView> = {}): PlanView => ({
  address: PublicKey.default.toBase58(),
  owner: PublicKey.default.toBase58(),
  asset: "SOL",
  direction: "down",
  distancePct: 0.1,
  tolerancePct: 0.03,
  coverUsd: 20,
  maxPremiumUsd: 5,
  maxPrice: 0.5,
  endTs: T0 + 7 * DAY,
  active: true,
  lastMarket: null,
  lastEndTs: 0,
  renewals: 0,
  totalPremiumUsd: 0,
  totalCoverUsd: 0,
  createdTs: T0,
  ...p,
});

const mkt = (barrier: number, p: Partial<TouchMarketView> = {}): TouchMarketView => ({
  address: `tm${barrier}`,
  pmMarket: `pm${barrier}`,
  asset: "SOL",
  direction: "down",
  barrier,
  startTs: T0 - DAY,
  endTs: T0 + DAY,
  touched: false,
  resolved: false,
  yesPrice: 0.2,
  liquidityUsd: 100,
  ...p,
});

describe("plan helpers", () => {
  it("daily grid", () => {
    expect(nextDailyExpiry(T0)).toBe(T0 + DAY);
    expect(nextDailyExpiry(T0 - 1)).toBe(T0);
    expect(nextDailyExpiry(T0 + 3600)).toBe(T0 + DAY);
    expect(renewalsLeft(T0 + 7 * DAY, T0 + 60)).toBe(7);
    expect(renewalsLeft(T0 + DAY - 1, T0 + 60)).toBe(0);
    expect(planBudgetUsd({ maxPremiumUsd: 2.5, endTs: T0 + 3 * DAY }, T0 + 60)).toBe(7.5);
  });

  it("picks the next-expiry market closest to the plan distance, inside the band", () => {
    const spot = 100;
    expect(barrierDistance(mkt(90), spot)).toBeCloseTo(0.1);
    const ms = [mkt(95), mkt(91), mkt(88), mkt(80), mkt(90, { touched: true }), mkt(90, { endTs: T0 + 2 * DAY }), mkt(90, { asset: "BTC" }), mkt(110, { direction: "up" })];
    expect(pickRenewalMarket(plan(), ms, spot, T0 + 60)?.barrier).toBe(91);
    expect(pickRenewalMarket(plan({ tolerancePct: 0.005 }), ms, spot, T0 + 60)).toBeNull();
    expect(pickRenewalMarket(plan({ lastEndTs: T0 + DAY }), ms, spot, T0 + 60)).toBeNull();
    expect(pickRenewalMarket(plan({ active: false }), ms, spot, T0 + 60)).toBeNull();
    expect(pickRenewalMarket(plan({ endTs: T0 + DAY - 1 }), ms, spot, T0 + 60)).toBeNull();
    expect(pickRenewalMarket(plan({ direction: "up" }), ms, spot, T0 + 60)?.barrier).toBe(110);
  });

  it("plan PDA is per owner, asset and side", () => {
    const o = new PublicKey("EXFuUdWadRvT777xukKf3iiLuAG128owdti7qVD26NEH");
    expect(planPda(o, "SOL", "down").equals(planPda(o, "SOL", "up"))).toBe(false);
    expect(planPda(o, "SOL", "down").equals(planPda(o, "BTC", "down"))).toBe(false);
  });
});
