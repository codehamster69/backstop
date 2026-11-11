import { describe, expect, it } from "vitest";
import { wick, wickRow, wickSentence } from "./wickReport";

describe("wick report", () => {
  it("has every asset, side and leverage", () => {
    expect(wick.rows).toHaveLength(18);
    for (const a of ["SOL", "BTC", "ETH"]) for (const s of ["long", "short"] as const) for (const l of [5, 10, 20]) expect(wickRow(a, s, l).days).toBe(180);
  });
  it("keeps recoveries within touches", () => {
    for (const r of wick.rows) {
      expect(r.backIn1h).toBeLessThanOrEqual(r.touched);
      expect(r.backIn24h).toBeLessThanOrEqual(r.touched);
    }
  });
  it("writes the sentence from the numbers", () => {
    const r = wickRow("SOL", "long", 20);
    const s = wickSentence(r);
    expect(s).toContain(`${r.touched} days`);
    expect(s).toContain(`${r.backIn1h} of them`);
  });
});
