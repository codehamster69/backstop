import { describe, expect, it } from "vitest";
import { CATCH, Y, catchFrame } from "../brand/catch";
import {
  COVER_Y, DIP_HALF, PATH, PATH_LENGTH, TOUCH, WORLD, barDipAt, priceAt, svgLenToWorldLen, svgYToPrice, tFromDashOffset,
  toWorld, worldFrame, worldX, worldY,
} from "./world";

const MOMENTS = [0, 3600, 3900, 4700, 6000];

describe("world mapping", () => {
  it("puts the water surface at the liquidation price and the bar at the cover price", () => {
    expect(worldY(CATCH.liqPrice)).toBe(0);
    expect(COVER_Y).toBeCloseTo((CATCH.coverPrice - CATCH.liqPrice) * WORLD.perDollar, 9);
    expect(priceAt(COVER_Y)).toBeCloseTo(CATCH.coverPrice, 9);
  });

  it("inverts the SVG's price scale", () => {
    for (const p of [124.1, 126, 130, 149.4]) expect(svgYToPrice(Y(p))).toBeCloseTo(p, 9);
  });

  it("maps the ends of the path to the scene's ends", () => {
    expect(worldX(20)).toBeCloseTo(WORLD.left, 9);
    expect(worldX(530)).toBeCloseTo(WORLD.right, 9);
    expect(PATH).toHaveLength(CATCH.points.length);
  });

  it("touches at the cover line; the wick goes under the water", () => {
    expect(TOUCH.y).toBeCloseTo(COVER_Y, 9);
    expect(PATH[CATCH.liqIndex]!.y).toBeLessThan(0);
  });

  it("maps drawn length monotonically onto the scene path", () => {
    expect(svgLenToWorldLen(0)).toBe(0);
    expect(svgLenToWorldLen(CATCH.pathLength)).toBeCloseTo(PATH_LENGTH, 9);
    let prev = -1;
    for (let l = 0; l <= CATCH.pathLength; l += 7) {
      const w = svgLenToWorldLen(l);
      expect(w).toBeGreaterThanOrEqual(prev);
      prev = w;
    }
  });
});

describe("worldFrame agrees with catchFrame", () => {
  it.each(MOMENTS)("t = %i", (t) => {
    const f = catchFrame(t);
    const w = worldFrame(t);
    const head = toWorld(f.head);
    expect(w.head.x).toBeCloseTo(head.x, 9);
    expect(w.head.y).toBeCloseTo(head.y, 9);
    expect(w.touched).toBe(f.touched);
    expect(w.payout).toBe(f.payout);
    expect(w.storyOpacity).toBe(f.sceneOpacity);
    expect(w.liqNoteOpacity).toBe(f.liqNoteOpacity);
    expect(w.ringOpacity).toBe(f.ringOpacity);
    // the ball sits at the end of the drawn line
    expect(w.progress).toBeGreaterThanOrEqual(0);
    expect(w.progress).toBeLessThanOrEqual(1);
  });

  it("strikes the bar at T_TOUCH and the bar dips as deep as the SVG line", () => {
    const w = worldFrame(CATCH.T_TOUCH);
    expect(w.head.x).toBeCloseTo(TOUCH.x, 9);
    expect(w.head.y).toBeCloseTo(COVER_Y, 9);
    // SVG peak dip is 13 viewBox units = 1.3 dollars
    expect(w.dip).toBeCloseTo(1.3 * WORLD.perDollar, 9);
    expect(w.ripple).toBe(0);
    expect(worldFrame(CATCH.T_TOUCH - 1).ripple).toBe(-1);
  });

  it("pays the full cover by T_END and keeps the line fully drawn", () => {
    const w = worldFrame(CATCH.T_END);
    expect(w.payout).toBe(CATCH.payout);
    expect(w.progress).toBeCloseTo(1, 9);
  });
});

describe("bar dip profile", () => {
  it("peaks at the touch and is zero beyond the dip's half width", () => {
    expect(barDipAt(TOUCH.x, 0.3)).toBeCloseTo(0.3, 9);
    expect(barDipAt(TOUCH.x + DIP_HALF, 0.3)).toBe(0);
    expect(barDipAt(TOUCH.x - DIP_HALF * 1.5, 0.3)).toBe(0);
    expect(barDipAt(TOUCH.x + DIP_HALF / 2, 0.3)).toBeCloseTo(0.15, 9);
  });
});

describe("reading the SVG's moment back", () => {
  it.each([16, 1000, 3000, 3600, 4000, 4600])("recovers t = %i from the dash offset", (t) => {
    expect(tFromDashOffset(catchFrame(t).dashOffset)).toBeCloseTo(t, 6);
  });
  it("cannot tell the moment before the draw or after it", () => {
    expect(tFromDashOffset(catchFrame(0).dashOffset)).toBeNull();
    expect(tFromDashOffset(catchFrame(6000).dashOffset)).toBeNull();
    expect(tFromDashOffset(Number.NaN)).toBeNull();
  });
});
