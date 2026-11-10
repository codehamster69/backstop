import type { Asset, Direction, PerpPosition, TouchMarketView } from "./types";

// Complementary error function. Numerical Recipes erfcc (Chebyshev fit),
// fractional error below 1.2e-7 for all x.
export function erfc(x: number): number {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const ans =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t *
                                  (1.48851587 +
                                    t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return x >= 0 ? ans : 2 - ans;
}

// Standard normal CDF, built on erfc. Accurate to about 1e-7.
export function Phi(x: number): number {
  return 0.5 * erfc(-x / Math.SQRT2);
}

// Probability that a driftless lognormal price touches `barrier` within `days`.
// p = 2 * Phi(-|ln(barrier/spot)| / (sigmaAnnual * sqrt(days/365)))
export function touchProbability(
  spot: number,
  barrier: number,
  sigmaAnnual: number,
  days: number,
): number {
  if (!(spot > 0) || !(barrier > 0)) {
    throw new RangeError("spot and barrier must be positive");
  }
  if (!(sigmaAnnual >= 0) || !(days >= 0)) {
    throw new RangeError("sigmaAnnual and days must be non-negative");
  }
  if (barrier === spot) return 1;
  const denom = sigmaAnnual * Math.sqrt(days / 365);
  if (denom === 0) return 0; // no movement, barrier is never reached
  const z = Math.abs(Math.log(barrier / spot)) / denom;
  // 2 * Phi(-z) == erfc(z / sqrt(2)), which avoids cancellation in the tail.
  const p = erfc(z / Math.SQRT2);
  return Math.min(1, Math.max(0, p));
}

// Initial pm-AMM price in bps, clamped to the program's accepted range 100..=9900.
export function seedPriceBps(p: number): number {
  const bps = Math.round(p * 1e4);
  return Math.min(9900, Math.max(100, bps));
}

// Rounds `x` to the nearest multiple of `tick`, with float noise removed.
function roundToTick(x: number, tick: number): number {
  const n = Math.round(x / tick);
  return parseFloat((n * tick).toPrecision(12));
}

// Barriers the keeper lists for one asset and expiry.
// For each step s, emits a Down barrier at spot*(1-s) and an Up barrier at spot*(1+s),
// each rounded to the nearest tick. Duplicates are dropped.
export function barrierLadder(
  spot: number,
  pctSteps: number[],
  tick: number,
): { direction: Direction; barrier: number }[] {
  if (!(spot > 0)) throw new RangeError("spot must be positive");
  if (!(tick > 0)) throw new RangeError("tick must be positive");
  const out: { direction: Direction; barrier: number }[] = [];
  const seen = new Set<string>();
  const add = (direction: Direction, barrier: number) => {
    if (!(barrier > 0)) return;
    const key = `${direction}:${barrier}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ direction, barrier });
  };
  for (const s of pctSteps) {
    if (!(s > 0 && s < 1)) {
      throw new RangeError(`pct step must be in (0, 1), got ${s}`);
    }
    add("down", roundToTick(spot * (1 - s), tick));
    add("up", roundToTick(spot * (1 + s), tick));
  }
  return out;
}

// Long positions use Down markets, shorts use Up markets.
// Down: the market barrier must be at or above liqPrice, and the lowest such barrier wins.
// Up: the market barrier must be at or below liqPrice, and the highest such barrier wins.
// Ties on barrier go to the latest expiry. Markets that are resolved, touched, of the
// wrong asset or direction, or expired (endTs <= now) are ignored. Returns null if none qualify.
export function selectCoverMarket(
  pos: PerpPosition,
  markets: TouchMarketView[],
  now: number,
): TouchMarketView | null {
  const direction: Direction = pos.side === "long" ? "down" : "up";
  let best: TouchMarketView | null = null;

  for (const m of markets) {
    if (m.resolved || m.touched) continue;
    if (m.asset !== pos.asset) continue;
    if (m.direction !== direction) continue;
    if (m.endTs <= now) continue;

    const qualifies =
      direction === "down" ? m.barrier >= pos.liqPrice : m.barrier <= pos.liqPrice;
    if (!qualifies) continue;

    if (best === null) {
      best = m;
      continue;
    }
    // Closest barrier to the liquidation price wins: lowest for Down, highest for Up.
    const closer =
      direction === "down" ? m.barrier < best.barrier : m.barrier > best.barrier;
    if (closer || (m.barrier === best.barrier && m.endTs > best.endTs)) {
      best = m;
    }
  }
  return best;
}

// USDC a trader should cover: collateralUsd * coveragePct, rounded down to 2 decimals.
export function coverTokens(pos: PerpPosition, coveragePct: number): number {
  if (!(coveragePct >= 0 && coveragePct <= 1)) {
    throw new RangeError("coveragePct must be between 0 and 1");
  }
  const raw = pos.collateralUsd * coveragePct;
  // Small epsilon stops values like 28.999999999 from rounding down a cent.
  return Math.floor(raw * 100 + 1e-9) / 100;
}

// Market name, for example "SOL<=142.50 by 2026-11-21 08:00Z". At most 64 bytes.
// endTs is a unix timestamp in seconds.
export function marketName(
  asset: Asset,
  direction: Direction,
  barrier: number,
  endTs: number,
): string {
  if (!(barrier > 0) || !Number.isFinite(barrier)) {
    throw new RangeError("barrier must be a positive finite number");
  }
  const op = direction === "down" ? "<=" : ">=";
  // "2026-11-21T08:00:00.000Z" -> "2026-11-21 08:00Z"
  const iso = new Date(endTs * 1000).toISOString();
  const when = `${iso.slice(0, 10)} ${iso.slice(11, 16)}Z`;
  const name = `${asset}${op}${barrier.toFixed(2)} by ${when}`;
  if (new TextEncoder().encode(name).length > 64) {
    throw new RangeError("market name exceeds 64 bytes");
  }
  return name;
}
