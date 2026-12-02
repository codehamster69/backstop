import { describe, expect, it } from "vitest";
import type { TouchMarketView } from "@backstop/core";
import { approvalUsd, endForDays, nextDayMarkets, nextExpiry, renewalsLeft, suggestTerms, toleranceFor } from "./plans";

const T0 = 1_800_000_000; // 08:00 UTC
const DAY = 86_400;
const m = (barrier: number, p: Partial<TouchMarketView> = {}): TouchMarketView => ({
  address: `a${barrier}`, pmMarket: `p${barrier}`, asset: "SOL", direction: "down", barrier, startTs: T0, endTs: T0 + DAY,
  touched: false, resolved: false, yesPrice: 0.2, liquidityUsd: 100, ...p,
});

describe("plans", () => {
  it("grid, renewals and end dates agree with the program", () => {
    expect(nextExpiry(T0)).toBe(T0 + DAY);
    expect(nextExpiry(T0 + 100)).toBe(T0 + DAY);
    expect(endForDays(7, T0 + 100)).toBe(T0 + 7 * DAY);
    expect(renewalsLeft(endForDays(7, T0 + 100), T0 + 100)).toBe(7);
    expect(renewalsLeft(endForDays(1, T0 + 100), T0 + 100)).toBe(1);
  });

  it("lists next-day markets for the side, nearest first", () => {
    const list = nextDayMarkets([m(90), m(95), m(80, { endTs: T0 + 2 * DAY }), m(110, { direction: "up" }), m(92, { touched: true })], "SOL", "down", 100, T0 + 60);
    expect(list.map((x) => x.m.barrier)).toEqual([95, 90]);
  });

  it("suggests a budget and cap with headroom, below the cover", () => {
    const s = suggestTerms(50, 4);
    expect(s.maxPrice).toBeCloseTo(0.1);
    expect(s.maxPremiumUsd).toBe(5);
    const tight = suggestTerms(10, 9.5);
    expect(tight.maxPrice).toBe(0.99);
    expect(tight.maxPremiumUsd).toBeLessThan(10);
    expect(toleranceFor(0.1)).toBeCloseTo(0.04);
    expect(toleranceFor(0.02)).toBe(0.02);
  });

  it("approval covers this plan and the other active ones", () => {
    const now = T0 + 60;
    expect(approvalUsd({ maxPremiumUsd: 2, endTs: endForDays(3, now) }, [{ maxPremiumUsd: 1, endTs: endForDays(2, now), active: true }, { maxPremiumUsd: 9, endTs: endForDays(9, now), active: false }], now)).toBe(8);
  });
});
