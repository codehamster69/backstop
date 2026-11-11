import type { PerpPosition, TouchMarketView } from "@backstop/core";
import { distanceFrac, pct, price } from "./format";

/** Fraction of spot between spot and the liquidation price; positive when liquidation is still ahead. */
export function liqDistance(pos: PerpPosition, spot: number): number {
  return pos.side === "long" ? -distanceFrac(spot, pos.liqPrice) : distanceFrac(spot, pos.liqPrice);
}

/**
 * Explains why `selectCoverMarket` found nothing, in terms of the barrier Backstop
 * would have to list. Call only when no market was selected.
 */
export function missingBarrierMessage(pos: PerpPosition, markets: TouchMarketView[], spot: number, now: number): string {
  const direction = pos.side === "long" ? "down" : "up";
  const dirWord = direction === "down" ? "Down" : "Up";
  const live = markets.filter(
    (m) => m.asset === pos.asset && m.direction === direction && !m.resolved && !m.touched && m.endTs > now,
  );
  if (liqDistance(pos, spot) <= 0) {
    return `This position is already at or past its liquidation price (${price(pos.liqPrice)}), so there is nothing left to insure.`;
  }
  const need =
    direction === "down"
      ? `a ${pos.asset} cover line at or above ${price(pos.liqPrice)}`
      : `a ${pos.asset} cover line at or below ${price(pos.liqPrice)}`;
  if (live.length === 0) {
    return `No ${pos.asset} cover lines on the ${dirWord.toLowerCase()} side are listed right now. Backstop needs ${need}. Try again after the next listing, at 08:00 UTC.`;
  }
  const nearest = live.reduce((a, b) =>
    Math.abs(a.barrier - spot) <= Math.abs(b.barrier - spot) ? a : b,
  );
  const gap = Math.abs(distanceFrac(spot, nearest.barrier));
  return `Missing barrier: this position needs ${need}. The closest listed line is ${price(nearest.barrier)}, ${pct(gap)} from the mark, which is past your liquidation price, so it would pay too late. Lower your leverage or check back after the next listing.`;
}

export function isFiniteNumber(x: number): boolean {
  return typeof x === "number" && Number.isFinite(x);
}

export interface ManualInput {
  asset: string;
  side: string;
  sizeUsd: string;
  collateralUsd: string;
  entryPrice: string;
  liqPrice: string;
}

/** Validates the manual-entry form. Returns an error string or the parsed position. */
export function parseManualPosition(
  f: ManualInput,
): { error: string } | { position: PerpPosition } {
  const size = Number(f.sizeUsd);
  const coll = Number(f.collateralUsd);
  const entry = Number(f.entryPrice);
  const liq = Number(f.liqPrice);
  if (f.asset !== "SOL" && f.asset !== "BTC" && f.asset !== "ETH") return { error: "Pick an asset." };
  if (f.side !== "long" && f.side !== "short") return { error: "Pick long or short." };
  for (const [name, v] of [
    ["Size", size],
    ["Collateral", coll],
    ["Entry price", entry],
    ["Liquidation price", liq],
  ] as const) {
    if (!(v > 0) || !Number.isFinite(v)) return { error: `${name} must be a positive number.` };
  }
  if (coll > size) return { error: "Collateral cannot exceed position size (leverage below 1x)." };
  if (f.side === "long" && liq >= entry) return { error: "For a long, the liquidation price must be below the entry price." };
  if (f.side === "short" && liq <= entry) return { error: "For a short, the liquidation price must be above the entry price." };
  const lev = size / coll;
  const frac = Math.abs(entry - liq) / entry;
  const lo = 0.5 / lev;
  const hi = 1 / lev;
  if (frac < lo * 0.95 || frac > hi * 1.05) {
    const typical = f.side === "long" ? entry * (1 - 0.9 / lev) : entry * (1 + 0.9 / lev);
    return {
      error: `At ${Math.round(lev * 10) / 10}x, a ${f.side} entered at ${price(entry)} usually liquidates around ${price(typical)}, not ${price(liq)}. Check the liquidation price in your venue's position panel.`,
    };
  }
  return {
    position: {
      venue: "manual",
      asset: f.asset,
      side: f.side,
      sizeUsd: size,
      collateralUsd: coll,
      entryPrice: entry,
      liqPrice: liq,
      leverage: Math.round((size / coll) * 10) / 10,
    },
  };
}

/** Sample manual position built around the live mark so the example always makes sense. */
export function exampleManual(asset: "SOL" | "BTC" | "ETH", side: "long" | "short", spot: number | undefined): ManualInput {
  const fallback = { SOL: 150, BTC: 100000, ETH: 3500 }[asset];
  const tick = spot && spot > 1000 ? 1 : 0.01;
  const entry = Math.round(((spot && spot > 0 ? spot : fallback) / tick)) * tick;
  const liq = side === "long" ? entry * 0.91 : entry * 1.09;
  return {
    asset,
    side,
    sizeUsd: "5000",
    collateralUsd: "500",
    entryPrice: String(Number(entry.toFixed(2))),
    liqPrice: String(Number(liq.toFixed(2))),
  };
}
