/**
 * World mapping for the Underwater scene: SVG Catch coordinates and prices to scene units.
 * Pure maths, no three.js, so it can be tested and imported without the GL chunk.
 *
 * The water surface (y = 0) is the liquidation price. x runs left to right like the SVG,
 * y is up, z is towards the camera. One price dollar is WORLD.perDollar units high.
 */
import { CATCH, DIP, DIP_HALF_WIDTH, catchFrame, ringDip, type Point } from "../brand/catch";

export type Vec3 = { x: number; y: number; z: number };

const X0 = 20; // first SVG sample
const X1 = 530; // last SVG sample

export const WORLD = {
  /** Scene x of the first and last price sample. */
  left: -1.6,
  right: 9.9,
  /** Scene units per dollar of price. */
  perDollar: 0.2,
} as const;

const perSvgX = (WORLD.right - WORLD.left) / (X1 - X0);
/** SVG y units per dollar (see `Y` in catch.ts: 10 units per dollar). */
const SVG_Y_PER_DOLLAR = 10;
const perSvgY = WORLD.perDollar / SVG_Y_PER_DOLLAR;

/** SVG x (viewBox units) to scene x. */
export const worldX = (svgX: number): number => WORLD.left + (svgX - X0) * perSvgX;
/** Price (USD) to scene y. The liquidation price is the water surface, y = 0. */
export const worldY = (price: number): number => (price - CATCH.liqPrice) * WORLD.perDollar;
/** SVG y (viewBox units) to price (USD). Inverse of `Y` in catch.ts. */
export const svgYToPrice = (svgY: number): number => 152 - (svgY - 40) / SVG_Y_PER_DOLLAR;
/** Scene y back to price. */
export const priceAt = (y: number): number => CATCH.liqPrice + y / WORLD.perDollar;
/** An SVG point to a scene point on the story plane (z = 0). */
export const toWorld = (p: Point): Vec3 => ({ x: worldX(p.x), y: worldY(svgYToPrice(p.y)), z: 0 });

/** The price path in scene units. */
export const PATH: readonly Vec3[] = CATCH.points.map(toWorld);
export const TOUCH: Vec3 = PATH[CATCH.touchIndex]!;
export const COVER_Y = worldY(CATCH.coverPrice);

const SVG_CUM: number[] = [0];
const W_CUM: number[] = [0];
for (let i = 1; i < CATCH.points.length; i++) {
  const a = CATCH.points[i - 1]!;
  const b = CATCH.points[i]!;
  SVG_CUM.push(SVG_CUM[i - 1]! + Math.hypot(b.x - a.x, b.y - a.y));
  const A = PATH[i - 1]!;
  const B = PATH[i]!;
  W_CUM.push(W_CUM[i - 1]! + Math.hypot(B.x - A.x, B.y - A.y, B.z - A.z));
}
/** Length of the price path in scene units. */
export const PATH_LENGTH = W_CUM[W_CUM.length - 1]!;

/** Length drawn along the SVG path (viewBox units) to length along the scene path. */
export function svgLenToWorldLen(svgLen: number): number {
  if (svgLen <= 0) return 0;
  for (let i = 1; i < SVG_CUM.length; i++) {
    const c1 = SVG_CUM[i]!;
    if (svgLen <= c1) {
      const c0 = SVG_CUM[i - 1]!;
      const f = (svgLen - c0) / (c1 - c0);
      return W_CUM[i - 1]! + f * (W_CUM[i]! - W_CUM[i - 1]!);
    }
  }
  return PATH_LENGTH;
}

/** Scale an SVG length on the y axis (the cover line's dip) into scene units. */
export const svgDyToWorld = (dy: number): number => dy * perSvgY;
/** Scale an SVG length on the x axis into scene units. */
export const svgDxToWorld = (dx: number): number => dx * perSvgX;

/** Half width of the bar's dip in scene units, from the SVG's Q curve. */
export const DIP_HALF = svgDxToWorld(DIP_HALF_WIDTH);

/**
 * Vertical offset of the bar at scene x for a given dip (scene units, positive is down).
 * A raised cosine window, which peaks at the same depth as the SVG's quadratic curve.
 */
export function barDipAt(x: number, dip: number): number {
  const u = (x - TOUCH.x) / DIP_HALF;
  if (u <= -1 || u >= 1) return 0;
  return dip * 0.5 * (1 + Math.cos(Math.PI * u));
}

/** Everything the 3D scene needs for one moment of the story, derived from `catchFrame(t)`. */
export type WorldFrame = {
  /** Length of the price line drawn, scene units. */
  drawn: number;
  /** Fraction of the path drawn, 0..1. */
  progress: number;
  head: Vec3;
  /** Bar dip at the touch point, scene units, positive is down. */
  dip: number;
  /** 0..1 brightening of the bar at the touch (from the SVG's stroke width). */
  flash: number;
  ringRadius: number;
  ringOpacity: number;
  /** Brass tint of the water under the bar, 0..1. */
  warm: number;
  /** Seconds since the touch, or -1 before it. Drives the water ripple. */
  ripple: number;
  liqNoteOpacity: number;
  /** Opacity of the story layers (line, ball, notes). */
  storyOpacity: number;
  touched: boolean;
  payout: number;
};

export function worldFrame(t: number): WorldFrame {
  const f = catchFrame(t);
  const svgLen = CATCH.pathLength - f.dashOffset;
  const drawn = svgLenToWorldLen(svgLen);
  const dt = t - CATCH.T_TOUCH;
  return {
    drawn,
    progress: drawn / PATH_LENGTH,
    head: toWorld(f.head),
    dip: f.touched ? svgDyToWorld(ringDip(dt, DIP)) : 0,
    flash: (f.coverWidth - 2.5) / 1.5,
    // ring radius in the SVG is 4..44 units; on the water it reads at 2.4x
    ringRadius: svgDxToWorld(f.ringR) * 2.4,
    ringOpacity: f.ringOpacity,
    warm: f.zoneOpacity * (f.touched ? 0.55 + 0.45 * Math.exp(-dt / 1600) : 0),
    ripple: f.touched ? dt / 1000 : -1,
    liqNoteOpacity: f.liqNoteOpacity,
    storyOpacity: f.sceneOpacity,
    touched: f.touched,
    payout: f.payout,
  };
}

/** Price level lines drawn far back, with their HTML labels. */
export const LEVELS = CATCH.gridPrices.map((p) => ({ price: p, y: worldY(p) }));

/**
 * Inverse of the SVG's draw: given the dash offset of the SVG price path, the story time it shows,
 * or null when it cannot be told (not yet started, fully drawn, or blank).
 */
export function tFromDashOffset(dashOffset: number): number | null {
  const L = CATCH.pathLength;
  const len = L - dashOffset;
  if (!(len > 0.01) || !(len < L - 0.01)) return null;
  const touchLen = SVG_CUM[CATCH.touchIndex]!;
  if (len <= touchLen) return (len / touchLen) * CATCH.T_TOUCH;
  return CATCH.T_TOUCH + ((len - touchLen) / (L - touchLen)) * (CATCH.T_END - CATCH.T_TOUCH);
}
