import { describe, expect, it } from "vitest";
import {
  Phi,
  barrierLadder,
  coverTokens,
  marketName,
  seedPriceBps,
  selectCoverMarket,
  touchProbability,
} from "./index";
import type { PerpPosition, TouchMarketView } from "./index";

// SPEC section 5 test vectors: touchProbability then seedPriceBps.
const VECTORS: {
  spot: number;
  barrier: number;
  sigma: number;
  days: number;
  p: number;
  bps: number;
}[] = [
  { spot: 100, barrier: 90, sigma: 0.8, days: 7, p: 0.341599, bps: 3416 },
  { spot: 150, barrier: 142.5, sigma: 0.9, days: 7, p: 0.680674, bps: 6807 },
  { spot: 150, barrier: 165, sigma: 0.9, days: 7, p: 0.444447, bps: 4444 },
  { spot: 100000, barrier: 80000, sigma: 0.5, days: 7, p: 0.00127, bps: 100 },
  { spot: 150, barrier: 149, sigma: 0.9, days: 1, p: 0.887086, bps: 8871 },
];

function pos(over: Partial<PerpPosition> = {}): PerpPosition {
  return {
    venue: "manual",
    asset: "SOL",
    side: "long",
    sizeUsd: 1000,
    collateralUsd: 100,
    entryPrice: 150,
    liqPrice: 120,
    leverage: 10,
    ...over,
  };
}

function market(over: Partial<TouchMarketView> = {}): TouchMarketView {
  return {
    address: "addr",
    pmMarket: "pm",
    asset: "SOL",
    direction: "down",
    barrier: 125,
    startTs: 0,
    endTs: 2_000_000,
    touched: false,
    resolved: false,
    yesPrice: 0.5,
    liquidityUsd: 1000,
    ...over,
  };
}

describe("Phi", () => {
  it("matches known normal CDF values", () => {
    expect(Phi(0)).toBeCloseTo(0.5, 7);
    expect(Phi(1)).toBeCloseTo(0.8413447, 6);
    expect(Phi(-1.96)).toBeCloseTo(0.0249979, 6);
    expect(Phi(3)).toBeCloseTo(0.9986501, 6);
  });
});

describe("touchProbability and seedPriceBps", () => {
  for (const v of VECTORS) {
    it(`spot ${v.spot} barrier ${v.barrier} sigma ${v.sigma} days ${v.days}`, () => {
      const p = touchProbability(v.spot, v.barrier, v.sigma, v.days);
      expect(Math.abs(p - v.p)).toBeLessThan(1e-5);
      expect(seedPriceBps(p)).toBe(v.bps);
    });
  }

  it("clamps seed price to 100..=9900", () => {
    expect(seedPriceBps(0)).toBe(100);
    expect(seedPriceBps(0.005)).toBe(100);
    expect(seedPriceBps(0.99999)).toBe(9900);
    expect(seedPriceBps(1)).toBe(9900);
  });

  it("returns 1 when barrier equals spot, 0 when there is no volatility", () => {
    expect(touchProbability(100, 100, 0.8, 7)).toBe(1);
    expect(touchProbability(100, 90, 0, 7)).toBe(0);
  });

  it("rejects non-positive spot and barrier", () => {
    expect(() => touchProbability(0, 90, 0.8, 7)).toThrow(RangeError);
    expect(() => touchProbability(100, -1, 0.8, 7)).toThrow(RangeError);
  });
});

describe("barrierLadder", () => {
  it("emits a Down and an Up barrier per step, rounded to tick", () => {
    const ladder = barrierLadder(150, [0.05], 0.5);
    expect(ladder).toEqual([
      { direction: "down", barrier: 142.5 },
      { direction: "up", barrier: 157.5 },
    ]);
  });

  it("drops duplicates after rounding", () => {
    const ladder = barrierLadder(100, [0.01, 0.02], 5);
    // With tick 5, every barrier from both steps rounds to 100, so only one per direction remains.
    expect(ladder).toEqual([
      { direction: "down", barrier: 100 },
      { direction: "up", barrier: 100 },
    ]);
  });

  it("rejects invalid steps and tick", () => {
    expect(() => barrierLadder(100, [0], 1)).toThrow(RangeError);
    expect(() => barrierLadder(100, [1], 1)).toThrow(RangeError);
    expect(() => barrierLadder(100, [0.05], 0)).toThrow(RangeError);
  });
});

describe("selectCoverMarket", () => {
  const NOW = 1_000_000;

  it("long picks the lowest Down barrier at or above liq price", () => {
    const markets = [
      market({ barrier: 110, endTs: 2_000_000 }), // below liq, not eligible
      market({ barrier: 121, endTs: 2_000_000 }),
      market({ barrier: 130, endTs: 2_000_000 }),
    ];
    const m = selectCoverMarket(pos({ liqPrice: 120 }), markets, NOW);
    expect(m?.barrier).toBe(121);
  });

  it("short picks the highest Up barrier at or below liq price", () => {
    const markets = [
      market({ direction: "up", barrier: 170 }), // above liq, not eligible
      market({ direction: "up", barrier: 160 }),
      market({ direction: "up", barrier: 140 }),
    ];
    const m = selectCoverMarket(
      pos({ side: "short", liqPrice: 150 }),
      markets,
      NOW,
    );
    expect(m?.barrier).toBe(140);
    expect(m?.direction).toBe("up");
  });

  it("prefers the latest expiry when barriers tie", () => {
    const markets = [
      market({ barrier: 125, endTs: 1_500_000, address: "early" }),
      market({ barrier: 125, endTs: 1_900_000, address: "late" }),
    ];
    const m = selectCoverMarket(pos({ liqPrice: 120 }), markets, NOW);
    expect(m?.address).toBe("late");
  });

  it("returns null when nothing qualifies", () => {
    expect(selectCoverMarket(pos({ liqPrice: 120 }), [], NOW)).toBeNull();
    // Only a Down barrier below liq: not eligible for a long.
    expect(
      selectCoverMarket(pos({ liqPrice: 120 }), [market({ barrier: 100 })], NOW),
    ).toBeNull();
  });

  it("ignores resolved, touched, wrong asset, wrong direction and expired markets", () => {
    const bad = [
      market({ resolved: true }),
      market({ touched: true }),
      market({ asset: "BTC" }),
      market({ direction: "up", barrier: 110 }),
      market({ endTs: NOW }), // endTs <= now
    ];
    expect(selectCoverMarket(pos({ liqPrice: 120 }), bad, NOW)).toBeNull();
  });
});

describe("coverTokens", () => {
  it("is collateral times coverage, rounded down to 2 decimals", () => {
    expect(coverTokens(pos({ collateralUsd: 100 }), 0.5)).toBe(50);
    expect(coverTokens(pos({ collateralUsd: 10 }), 0.29)).toBe(2.9);
    expect(coverTokens(pos({ collateralUsd: 1 }), 1 / 3)).toBe(0.33);
    expect(coverTokens(pos({ collateralUsd: 100 }), 0)).toBe(0);
  });

  it("rejects coverage outside 0..1", () => {
    expect(() => coverTokens(pos(), -0.1)).toThrow(RangeError);
    expect(() => coverTokens(pos(), 1.1)).toThrow(RangeError);
  });
});

describe("marketName", () => {
  it("formats Down and Up names", () => {
    const endTs = Date.UTC(2026, 10, 21, 8, 0) / 1000;
    expect(marketName("SOL", "down", 142.5, endTs)).toBe(
      "SOL<=142.50 by 2026-11-21 08:00Z",
    );
    expect(marketName("SOL", "up", 165, endTs)).toBe(
      "SOL>=165.00 by 2026-11-21 08:00Z",
    );
  });

  it("never exceeds 64 bytes for prices up to 9,999,999.99", () => {
    const endTs = Date.UTC(2026, 11, 31, 23, 59) / 1000;
    for (const asset of ["SOL", "BTC", "ETH"] as const) {
      for (const direction of ["down", "up"] as const) {
        const name = marketName(asset, direction, 9_999_999.99, endTs);
        expect(new TextEncoder().encode(name).length).toBeLessThanOrEqual(64);
      }
    }
  });
});
