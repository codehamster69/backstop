import { describe, expect, it } from "vitest";
import type { PerpPosition, TouchMarketView } from "@backstop/core";
import { exampleManual, missingBarrierMessage, parseManualPosition } from "./cover";
import { buildMarkets, priceCover } from "./mock";
import { countdown, marketStatus } from "./format";

const base = { asset: "SOL", side: "long", sizeUsd: "5000", collateralUsd: "500", entryPrice: "150", liqPrice: "136" };

describe("parseManualPosition", () => {
  it("accepts a valid long and computes leverage", () => {
    const r = parseManualPosition(base);
    expect("position" in r && r.position.leverage).toBe(10);
  });
  it("rejects a long whose liquidation is above entry", () => {
    expect(parseManualPosition({ ...base, liqPrice: "160" })).toHaveProperty("error");
  });
  it("rejects a short whose liquidation is below entry", () => {
    expect(parseManualPosition({ ...base, side: "short" })).toHaveProperty("error");
  });
  it("rejects a liquidation price that does not fit the leverage", () => {
    const r = parseManualPosition({ ...base, liqPrice: "10" });
    expect(r).toHaveProperty("error");
    expect("error" in r && r.error).toMatch(/10x/);
  });
  it("builds an example that validates around the live mark", () => {
    for (const side of ["long", "short"] as const) {
      expect(parseManualPosition(exampleManual("SOL", side, 83.01))).toHaveProperty("position");
    }
  });
  it("rejects collateral above size", () => {
    expect(parseManualPosition({ ...base, collateralUsd: "9000" })).toHaveProperty("error");
  });
});

describe("mock markets", () => {
  const now = 1_790_000_000;
  const markets = buildMarkets(now);
  it("covers all states", () => {
    const states = new Set(markets.map((m) => marketStatus(m, now)));
    expect(states).toEqual(new Set(["active", "touched", "awaiting", "resolved-yes", "resolved-no"]));
  });
  it("has unique addresses", () => {
    expect(new Set(markets.map((m) => m.address)).size).toBe(markets.length);
  });
  it("prices cover above the raw YES price and rises with size", () => {
    const m = markets.find((x) => x.yesPrice > 0.1 && x.yesPrice < 0.9)!;
    const small = priceCover(m, 10);
    const big = priceCover(m, 500);
    expect(small.premiumUsd).toBeGreaterThan(10 * m.yesPrice);
    expect(big.avgPrice).toBeGreaterThan(small.avgPrice);
  });
  it("explains a missing barrier", () => {
    const pos: PerpPosition = { venue: "manual", asset: "SOL", side: "long", sizeUsd: 1, collateralUsd: 1, entryPrice: 148, liqPrice: 146, leverage: 1 };
    const msg = missingBarrierMessage(pos, markets as TouchMarketView[], 148.32, now);
    expect(msg).toContain("Missing barrier");
  });
});

describe("format", () => {
  it("counts down", () => {
    expect(countdown(1000 + 90_000, 1000)).toBe("1d 1h");
    expect(countdown(5, 10)).toBe("expired");
  });
});
