import { describe, expect, it } from "vitest";
import { ARRIVE_CAP, ARRIVE_STAGGER_MS, REVEAL_CAP, STAGGER_MS, shouldTick, staggerDelay } from "./stagger";

describe("staggerDelay", () => {
  it("steps by 60ms", () => {
    expect([0, 1, 2, 3].map((i) => staggerDelay(i))).toEqual([0, 60, 120, 180]);
  });
  it("caps at 8 children; later ones arrive together with the last", () => {
    const last = staggerDelay(REVEAL_CAP - 1);
    expect(last).toBe((REVEAL_CAP - 1) * STAGGER_MS);
    for (const i of [8, 9, 20, 100]) expect(staggerDelay(i)).toBe(last);
  });
  it("supports the 20ms / 12 child arrival stagger", () => {
    expect(staggerDelay(5, ARRIVE_STAGGER_MS, ARRIVE_CAP)).toBe(100);
    expect(staggerDelay(50, ARRIVE_STAGGER_MS, ARRIVE_CAP)).toBe((ARRIVE_CAP - 1) * ARRIVE_STAGGER_MS);
  });
  it("never goes negative", () => {
    expect(staggerDelay(-3)).toBe(0);
  });
});

describe("shouldTick", () => {
  it("does not fire on first render", () => {
    expect(shouldTick(undefined, 5)).toBe(false);
  });
  it("does not fire when a refetch returns the same value", () => {
    expect(shouldTick(5, 5)).toBe(false);
    expect(shouldTick("1.20", "1.20")).toBe(false);
  });
  it("fires when the value changes", () => {
    expect(shouldTick(5, 6)).toBe(true);
    expect(shouldTick("1.20", "1.21")).toBe(true);
  });
});
