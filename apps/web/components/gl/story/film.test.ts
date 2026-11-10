import { describe, expect, it } from "vitest";
import { CATCH } from "../../brand/catch";
import { C_MAX, C_MIN, C_TOUCH, SHOTS, chapterCoord, notches, readout, shotAt, storyTime, weights } from "./film";

describe("scroll film", () => {
  it("story time rises continuously, touches at the end of chapter 1 and holds after", () => {
    let prev = storyTime(C_MIN);
    for (let c = C_MIN; c <= C_MAX; c += 0.01) {
      const t = storyTime(c);
      expect(t).toBeGreaterThanOrEqual(prev);
      expect(t - prev).toBeLessThan(60); // no jumps between neighbouring scroll positions
      prev = t;
    }
    expect(storyTime(C_MIN)).toBeGreaterThan(0); // the line is already partly drawn
    expect(storyTime(C_TOUCH)).toBe(CATCH.T_TOUCH);
    expect(storyTime(2)).toBe(storyTime(4));
    expect(storyTime(4)).toBeLessThan(CATCH.T_HOLD); // never fades out
  });

  it("the camera rests on each chapter's shot and never jumps", () => {
    for (let i = 0; i < SHOTS.length; i++) expect(shotAt(i, 1.6).pos).toEqual(SHOTS[i]!.wide.pos);
    let prev = shotAt(C_MIN, 1.6);
    for (let c = C_MIN; c <= C_MAX + 0.001; c += 0.01) {
      const s = shotAt(c, 1.6);
      const d = Math.hypot(s.pos.x - prev.pos.x, s.pos.y - prev.pos.y, s.pos.z - prev.pos.z);
      expect(d).toBeLessThan(0.4);
      prev = s;
    }
  });

  it("each chapter shows its own element", () => {
    expect(weights(0).notches).toBe(0);
    expect(weights(1).notches).toBe(1);
    expect(weights(1).tag).toBe(1);
    expect(weights(2).expiry).toBe(1);
    expect(weights(3).slip).toBe(true);
    expect(weights(2).slip).toBe(false);
    expect(weights(4).slip).toBe(false);
    expect(weights(4).ladder).toBe(1);
    expect(weights(3).ladder).toBe(0);
  });

  it("the payout completes at expiry, not at the touch", () => {
    expect(readout(0)).toEqual({ label: "Watching Pyth", figure: 0, paid: false });
    expect(readout(1)).toEqual({ label: "Touched. Pays at expiry", figure: 0, paid: false });
    expect(readout(3)).toEqual({ label: "Paid at expiry", figure: CATCH.payout, paid: true });
    expect(readout(4).figure).toBe(CATCH.payout);
  });

  it("one notch sits exactly at the touch", () => {
    const n = notches();
    expect(n.filter((x) => x.touch)).toHaveLength(1);
    expect(n.length).toBeGreaterThan(20);
    for (let i = 1; i < n.length; i++) expect(n[i]!.s).toBeGreaterThan(n[i - 1]!.s);
  });

  it("chapter coordinate follows the reading line between chapter centres", () => {
    const centers = [1000, 1900, 2800, 3700, 4600];
    expect(chapterCoord(1000, centers)).toBe(0);
    expect(chapterCoord(2350, centers)).toBeCloseTo(1.5);
    expect(chapterCoord(4600, centers)).toBe(4);
    expect(chapterCoord(9000, centers)).toBe(C_MAX);
    expect(chapterCoord(-9000, centers)).toBe(C_MIN);
    expect(chapterCoord(1000 - 450, centers)).toBeCloseTo(-0.5);
  });
});
