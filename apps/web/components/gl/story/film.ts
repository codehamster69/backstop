/**
 * The How it works scroll film (PX03): pure maths, no three.js and no DOM, so it is unit tested and
 * safe to import from the first-load bundle.
 *
 * Everything is a function of the chapter coordinate `c`: 0 when chapter 1's text is centred in the
 * reading area, 1 for chapter 2, ... 4 for chapter 5. It is continuous, so scrolling back plays the
 * film backward.
 */
import { INSTANT_PAYOUT } from "../../../lib/instantPayout";
import { CATCH, easeOutCubic } from "../../brand/catch";
import { PATH, TOUCH, type Vec3 } from "../world";

export const CHAPTERS = 5;
/** Lowest and highest chapter coordinate the film shows (before chapter 1 is centred, after chapter 5). */
export const C_MIN = -0.6;
export const C_MAX = CHAPTERS - 1;

/** Chapter 1 ends with the touch. */
export const C_TOUCH = 0.45;
/** Story time at C_MIN: the line is already partly drawn, so the stage is never empty. */
export const T_START = 1300;
/** Story time once the wick has gone under and come back; held from chapter 2 on. */
export const T_SETTLED = CATCH.T_END + 1700;
const C_SETTLED = 1.6;

/** Scene x of the expiry hairline and the width of the grace band after it. */
export const EXPIRY_X = 12.6;
export const GRACE_W = 0.9;
export const EXPIRY_TOP = 3.2;

/** The Pyth update that proves the touch (shown as a tag in chapter 2). */
export const PYTH_TAG = { feed: "SOL/USD", price: CATCH.coverPrice, published: "14:32:07.400 UTC" } as const;

export const clamp01 = (k: number) => Math.min(1, Math.max(0, k));
/** 0 below a, 1 above b, smooth between. */
export const smooth = (a: number, b: number, x: number) => {
  const k = clamp01((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
/** Up between a and b, down between c and d. */
const bump = (a: number, b: number, c: number, d: number, x: number) => smooth(a, b, x) * (1 - smooth(c, d, x));

/** Story time (ms on the Catch's clock) for chapter coordinate c. */
export function storyTime(c: number): number {
  if (c <= C_TOUCH) return T_START + (CATCH.T_TOUCH - T_START) * clamp01((c - C_MIN) / (C_TOUCH - C_MIN));
  return CATCH.T_TOUCH + (T_SETTLED - CATCH.T_TOUCH) * clamp01((c - C_TOUCH) / (C_SETTLED - C_TOUCH));
}

/** How much of each story element shows at c, 0..1. */
export type FilmWeights = {
  /** Pyth publish notches along the line (chapter 2). */
  notches: number;
  /** The notch at the touch turns Brass. */
  touchNotch: number;
  /** The HTML proof tag beside the touch. */
  tag: number;
  /** The expiry hairline and the grace band (chapters 3 and 4). */
  expiry: number;
  /** The ladder of other cover lines (chapter 5). */
  ladder: number;
  /** Payout count at expiry, 0..1 (chapter 4). */
  paid: number;
  /** The cover slip is printed. */
  slip: boolean;
  /** The cover and liquidation labels (chapters 1 and 2). */
  levels: number;
};

export function weights(c: number): FilmWeights {
  return {
    notches: bump(0.5, 0.9, 1.55, 2.0, c),
    touchNotch: smooth(0.75, 1.0, c) * (1 - smooth(3.3, 3.8, c)),
    tag: bump(0.7, 1.0, 1.4, 1.65, c),
    expiry: bump(1.4, 1.85, 3.35, 3.8, c),
    ladder: smooth(3.25, 3.85, c),
    paid: easeOutCubic((c - 2.5) / 0.45),
    slip: c >= 2.75 && c < 3.55,
    levels: 1 - smooth(1.35, 1.75, c),
  };
}

export type ReadoutState = { label: string; figure: number; paid: boolean };

/** The readout in the stage's top right. The payout completes at expiry, or within a minute of the touch when the program pays from its reserve. */
export function readout(c: number): ReadoutState {
  const w = weights(c);
  if (c < C_TOUCH) return { label: "Watching Pyth", figure: 0, paid: false };
  if (w.paid <= 0) return { label: INSTANT_PAYOUT ? "Touched. Paying out" : "Touched. Pays at expiry", figure: 0, paid: false };
  const label = INSTANT_PAYOUT ? (w.paid >= 1 ? "Paid" : "Paying out") : w.paid >= 1 ? "Paid at expiry" : "Expiry. Paying out";
  return { label, figure: CATCH.payout * w.paid, paid: true };
}

// ---------------------------------------------------------------- camera

export type Shot = { pos: Vec3; look: Vec3; fov: number };
type ShotPair = { wide: Shot; tall: Shot };

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/**
 * One framing per chapter. Wide is a laptop (the text column covers the left third, so the subject
 * sits right of centre), tall is the 46vh phone stage (PX02's portrait framing, pulled back to fit the whole line).
 */
export const SHOTS: readonly ShotPair[] = [
  // 1. wide: the price falls toward the bar
  { wide: { pos: v(2.0, 3.0, 14.8), look: v(2.7, 2.3, 0), fov: 31 }, tall: { pos: v(4.6, 3.0, 18.0), look: v(4.4, 1.9, 0), fov: 33 } },
  // 2. close on the touch point, the Pyth notches
  { wide: { pos: v(6.1, 1.1, 10.0), look: v(6.6, 1.0, 0), fov: 30 }, tall: { pos: v(6.6, 1.3, 8.6), look: v(6.4, 1.1, 0), fov: 33 } },
  // 3. along the bar to the expiry line
  { wide: { pos: v(10.5, 1.75, 10.4), look: v(11.0, 1.75, 0), fov: 30 }, tall: { pos: v(12.2, 1.8, 9.6), look: v(12.4, 1.7, 0), fov: 33 } },
  // 4. at the expiry line, the slip prints on the right
  { wide: { pos: v(12.0, 1.8, 10.6), look: v(12.7, 1.6, 0), fov: 30 }, tall: { pos: v(12.6, 2.3, 10.4), look: v(12.7, 2.1, 0), fov: 33 } },
  // 5. back and up: the ladder of cover lines receding into the fog
  { wide: { pos: v(5.0, 6.6, 20.5), look: v(7.0, 0.7, -8), fov: 32 }, tall: { pos: v(7.0, 6.4, 19.5), look: v(7.5, 0.6, -8), fov: 36 } },
];

/** Aspect of the wide and tall framings; shots blend between them by the stage's aspect. */
export const ASPECT_WIDE = 1.6;
export const ASPECT_TALL = 0.95;

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const lerpV = (a: Vec3, b: Vec3, k: number): Vec3 => v(lerp(a.x, b.x, k), lerp(a.y, b.y, k), lerp(a.z, b.z, k));
const lerpShot = (a: Shot, b: Shot, k: number): Shot => ({ pos: lerpV(a.pos, b.pos, k), look: lerpV(a.look, b.look, k), fov: lerp(a.fov, b.fov, k) });

/**
 * The camera at c for a stage of this aspect. It rests while a chapter is centred and travels
 * between chapters (smoothstep on the fractional part), so it never jumps.
 */
export function shotAt(c: number, aspect: number): Shot {
  const cc = Math.min(C_MAX, Math.max(0, c));
  const i = Math.min(C_MAX - 1, Math.floor(cc));
  const k = smooth(0, 1, cc - i);
  const ka = clamp01((aspect - ASPECT_TALL) / (ASPECT_WIDE - ASPECT_TALL));
  const at = (p: ShotPair) => lerpShot(p.tall, p.wide, ka);
  return lerpShot(at(SHOTS[i]!), at(SHOTS[i + 1]!), k);
}

/** Fog range: the hero's, pushed back for the wide pull-back of chapter 5 so the ladder reads. */
export function fogAt(c: number): { near: number; far: number } {
  const k = smooth(3.0, 4.0, c);
  return { near: lerp(17, 22, k), far: lerp(50, 62, k) };
}

// ---------------------------------------------------------------- objects

/** A Pyth publish notch on the price line: where, and how far along the line (scene units). */
export type Notch = { at: Vec3; s: number; touch: boolean };

/** Notches at even spacing along the price line, one of them exactly at the touch. */
export function notches(spacing = 0.42): Notch[] {
  const cum: number[] = [0];
  for (let i = 1; i < PATH.length; i++) {
    const a = PATH[i - 1]!;
    const b = PATH[i]!;
    cum.push(cum[i - 1]! + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
  }
  const total = cum[cum.length - 1]!;
  const touchS = cum[CATCH.touchIndex]!;
  const pointAt = (s: number): Vec3 => {
    for (let i = 1; i < cum.length; i++) {
      if (s <= cum[i]!) {
        const f = (s - cum[i - 1]!) / (cum[i]! - cum[i - 1]!);
        return lerpV(PATH[i - 1]!, PATH[i]!, f);
      }
    }
    return { ...PATH[PATH.length - 1]! };
  };
  const out: Notch[] = [];
  for (let s = spacing * 0.5; s < total; s += spacing) {
    if (Math.abs(s - touchS) < spacing * 0.45) continue;
    out.push({ at: pointAt(s), s, touch: false });
  }
  out.push({ at: { ...TOUCH }, s: touchS, touch: true });
  return out.sort((a, b) => a.s - b.s);
}

/** Other cover lines the vault funds: brass bars at other heights and depths (chapter 5). */
export const LADDER: readonly { x: number; y: number; z: number; w: number }[] = [
  { x: 4.0, y: 0.95, z: -3.5, w: 30 },
  { x: 9.0, y: 0.5, z: -6.5, w: 26 },
  { x: 1.0, y: 1.35, z: -9.5, w: 34 },
  { x: 11.0, y: 0.75, z: -13, w: 30 },
  { x: 5.0, y: 1.7, z: -17, w: 40 },
  { x: 13.0, y: 0.4, z: -21.5, w: 36 },
  { x: 7.0, y: 1.15, z: -27, w: 46 },
];

/** Chapter coordinate from the reading line's page y and the chapters' centre page ys (piecewise linear). */
export function chapterCoord(focusY: number, centers: readonly number[]): number {
  const n = centers.length;
  if (n === 0) return 0;
  if (n === 1) return 0;
  let c: number;
  if (focusY <= centers[0]!) c = (focusY - centers[0]!) / (centers[1]! - centers[0]!);
  else if (focusY >= centers[n - 1]!) c = n - 1;
  else {
    let i = 1;
    while (i < n - 1 && focusY > centers[i]!) i++;
    c = i - 1 + (focusY - centers[i - 1]!) / (centers[i]! - centers[i - 1]!);
  }
  return Math.min(C_MAX, Math.max(C_MIN, c));
}
