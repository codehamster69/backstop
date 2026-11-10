/**
 * The Catch: pure maths for the signature hero animation.
 * A straight port of the script in design/reference/reference.html. No DOM.
 */

export type Point = { x: number; y: number };

/** Price (USD) to SVG y in the 600×380 viewBox. */
export const Y = (p: number): number => 40 + (152 - p) * 10;

/** [x, price] samples of the price path. */
const PRICES: ReadonlyArray<readonly [number, number]> = [
  [20, 148.3], [55, 149.4], [90, 147.8], [125, 148.6], [160, 146.2], [195, 147.1], [230, 144.0],
  [262, 145.2], [294, 141.6], [322, 142.8], [348, 138.9], [370, 140.1], [390, 135.5], [404, 131.0],
  [414, 126.0], [421, 123.2], [432, 128.4], [448, 133.0], [470, 136.4], [496, 135.1], [530, 138.2],
];

const POINTS: Point[] = PRICES.map(([x, p]) => ({ x, y: Y(p) }));
const CUM: number[] = [0];
for (let i = 1; i < POINTS.length; i++) {
  const a = POINTS[i - 1]!;
  const b = POINTS[i]!;
  CUM.push(CUM[i - 1]! + Math.hypot(b.x - a.x, b.y - a.y));
}
const LENGTH = CUM[CUM.length - 1]!;
const TOUCH_INDEX = 14;
const TOUCH = POINTS[TOUCH_INDEX]!;

export const CATCH = {
  width: 600,
  height: 380,
  points: POINTS,
  touchIndex: TOUCH_INDEX,
  /** The touch point (414, 300). */
  touch: TOUCH as Point,
  liqIndex: 15,
  coverPrice: 126.0,
  coverY: 300,
  liqPrice: 124.1,
  liqY: 319,
  gridPrices: [145, 140, 135, 130] as const,
  T_TOUCH: 3600,
  T_END: 4700,
  T_HOLD: 8600,
  T_LOOP: 9400,
  payout: 450,
  /** Total length of the price path, used as its stroke-dasharray. */
  pathLength: LENGTH,
  /** The full price path. Drawing is done with the dash offset. */
  pricePath: "M" + POINTS.map((p) => `${p.x} ${p.y}`).join(" L"),
} as const;

/** The frame that shows the whole story at rest (server render, reduced motion). */
export const T_REST = CATCH.T_END + 900;

export type CatchFrame = {
  dashOffset: number;
  head: Point;
  coverPath: string;
  coverWidth: number;
  ringR: number;
  ringOpacity: number;
  zoneOpacity: number;
  liqNoteOpacity: number;
  touched: boolean;
  payout: number;
  sceneOpacity: number;
};

function pointAt(len: number): Point {
  for (let i = 1; i < CUM.length; i++) {
    const c0 = CUM[i - 1]!;
    const c1 = CUM[i]!;
    if (len <= c1) {
      const f = (len - c0) / (c1 - c0);
      const a = POINTS[i - 1]!;
      const b = POINTS[i]!;
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    }
  }
  return { ...POINTS[POINTS.length - 1]! };
}

export const easeOutCubic = (k: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, k)), 3);

/** Damped cosine used by the cover line (and the sting's bar): 1 at dt=0, decaying. */
export const ringDip = (dt: number, amp: number): number => amp * Math.exp(-dt / 240) * Math.cos(dt / 34);

/** Peak dip of the cover line at the touch, in viewBox units (the 3D bar uses the same). */
export const DIP = 13;
/** Half width of the cover line's dip around the touch, in viewBox units. */
export const DIP_HALF_WIDTH = 90;
/** Duration of the ring pulse after the touch, ms. */
export const RING_MS = 640;

export function catchFrame(t: number): CatchFrame {
  const { T_TOUCH, T_END, T_HOLD, liqIndex, coverY } = CATCH;
  const pathLength = LENGTH;
  const touchLen = CUM[TOUCH_INDEX]!;
  const liqLen = CUM[liqIndex]!;
  const len =
    t < T_TOUCH
      ? touchLen * (Math.max(0, t) / T_TOUCH)
      : touchLen + (pathLength - touchLen) * Math.min(1, (t - T_TOUCH) / (T_END - T_TOUCH));
  const dt = t - T_TOUCH;
  const touched = dt >= 0;
  const d = touched ? ringDip(dt, DIP) : 0;
  const tx = TOUCH.x;
  const rp = touched ? Math.min(1, dt / RING_MS) : 0;
  const fade = t > T_HOLD ? 1 - (t - T_HOLD) / 400 : Math.min(1, Math.max(0, t) / 300);
  return {
    dashOffset: pathLength - len,
    head: pointAt(len),
    coverPath: `M0 ${coverY} L${tx - DIP_HALF_WIDTH} ${coverY} Q${tx} ${coverY + 2 * d} ${tx + DIP_HALF_WIDTH} ${coverY} L600 ${coverY}`,
    coverWidth: touched ? 2.5 + 1.5 * Math.exp(-dt / 500) : 2.5,
    ringR: 4 + 40 * rp,
    ringOpacity: touched ? 0.8 * (1 - rp) : 0,
    zoneOpacity: touched ? Math.min(1, dt / 300) : 0,
    liqNoteOpacity: len >= liqLen ? Math.min(1, (len - liqLen) / 30) : 0,
    touched,
    payout: touched ? CATCH.payout * easeOutCubic(dt / 800) : 0,
    sceneOpacity: Math.min(1, Math.max(0, fade)),
  };
}
