import { describe, expect, it } from "vitest";
import { CATCH, T_REST, Y, catchFrame } from "./catch";

/** Max vertical deviation of the cover path's control point from the line. */
function coverDip(path: string): number {
  const m = /Q[\d.-]+ ([\d.-]+)/.exec(path);
  if (!m) throw new Error(`no curve in ${path}`);
  return Math.abs(Number(m[1] ?? NaN) - CATCH.coverY) / 2;
}

describe("catch constants", () => {
  it("maps prices like the reference", () => {
    expect(Y(126)).toBe(300);
    expect(Y(124.1)).toBeCloseTo(319, 6);
    expect(CATCH.points).toHaveLength(21);
    expect(CATCH.points[CATCH.touchIndex]).toEqual({ x: 414, y: 300 });
  });
});

describe("catchFrame", () => {
  it("is untouched with no payout before the touch", () => {
    for (const t of [0, 1000, 2000, CATCH.T_TOUCH - 1]) {
      const f = catchFrame(t);
      expect(f.touched).toBe(false);
      expect(f.payout).toBe(0);
      expect(f.ringOpacity).toBe(0);
      expect(f.zoneOpacity).toBe(0);
    }
  });

  it("puts the head on the touch point at the touch", () => {
    const f = catchFrame(CATCH.T_TOUCH);
    expect(f.touched).toBe(true);
    expect(f.head.x).toBeCloseTo(414, 6);
    expect(f.head.y).toBeCloseTo(300, 6);
  });

  it("pays the full 450 once the count-up ends", () => {
    expect(catchFrame(CATCH.T_TOUCH + 800).payout).toBe(450);
    expect(catchFrame(CATCH.T_TOUCH + 400).payout).toBeGreaterThan(0);
    expect(catchFrame(CATCH.T_TOUCH + 400).payout).toBeLessThan(450);
  });

  it("dips the cover line at the touch and settles flat", () => {
    expect(coverDip(catchFrame(CATCH.T_TOUCH).coverPath)).toBeCloseTo(13, 6);
    expect(coverDip(catchFrame(CATCH.T_END + 900).coverPath)).toBeLessThan(0.5);
  });

  it("draws the whole path by the end", () => {
    expect(catchFrame(CATCH.T_END).dashOffset).toBeCloseTo(0, 6);
    expect(catchFrame(0).dashOffset).toBeCloseTo(CATCH.pathLength, 6);
    expect(catchFrame(T_REST).liqNoteOpacity).toBe(1);
  });

  it("fades the scene in and out", () => {
    expect(catchFrame(0).sceneOpacity).toBe(0);
    expect(catchFrame(300).sceneOpacity).toBe(1);
    expect(catchFrame(T_REST).sceneOpacity).toBe(1);
    expect(catchFrame(CATCH.T_HOLD + 400).sceneOpacity).toBe(0);
    expect(catchFrame(CATCH.T_LOOP).sceneOpacity).toBe(0);
  });

  it("pulses the ring from 4 to 44 over 640ms", () => {
    expect(catchFrame(CATCH.T_TOUCH).ringR).toBe(4);
    expect(catchFrame(CATCH.T_TOUCH + 640).ringR).toBe(44);
    expect(catchFrame(CATCH.T_TOUCH + 640).ringOpacity).toBe(0);
  });
});
