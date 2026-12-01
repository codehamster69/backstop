// "Keep me covered" (HW04): pure helpers for the /plan form and the Portfolio plan rows.
// The SDK (plan client) is loaded lazily by the callers; nothing here touches the chain.
import type { Asset, Direction, TouchMarketView } from "@backstop/core";

export const DAY = 86_400;
const GRID = 8 * 3_600; // daily markets expire at 08:00 UTC

/** Next 08:00 UTC expiry strictly after `ts` (same rule as the program and the SDK). */
export function nextExpiry(ts: number): number {
  const base = Math.floor((ts - GRID) / DAY) * DAY + GRID;
  return base > ts ? base : base + DAY;
}

/** Renewals left from `now` to `endTs`. */
export function renewalsLeft(endTs: number, now: number): number {
  const first = nextExpiry(now);
  return endTs < first ? 0 : Math.floor((endTs - first) / DAY) + 1;
}

/** The plan's end for `days` daily covers starting with the next expiry. */
export const endForDays = (days: number, now: number) => nextExpiry(now) + (Math.max(1, Math.round(days)) - 1) * DAY;

/** Cover side for a perp side: a long fears a drop, a short a rally. */
export const directionFor = (side: "long" | "short"): Direction => (side === "long" ? "down" : "up");

export const distanceOf = (m: Pick<TouchMarketView, "direction" | "barrier">, spot: number) =>
  m.direction === "down" ? (spot - m.barrier) / spot : (m.barrier - spot) / spot;

/** Daily markets that a plan for (asset, direction) could buy at the next expiry, nearest first. */
export function nextDayMarkets(markets: TouchMarketView[], asset: Asset, direction: Direction, spot: number, now: number) {
  const next = nextExpiry(now);
  return markets
    .filter((m) => m.asset === asset && m.direction === direction && m.endTs === next && !m.touched && !m.resolved)
    .map((m) => ({ m, distance: distanceOf(m, spot) }))
    .filter((x) => x.distance > 0)
    .sort((a, b) => a.distance - b.distance);
}

/** Band around the target distance: wide enough for a day of price drift, never past the target. */
export const toleranceFor = (distance: number) => Math.min(distance, Math.max(0.03, distance * 0.4));

/** Headroom over today's quote for the daily budget and the price cap (docs/SECURITY.md H8). */
export const HEADROOM = 1.25;

export interface SuggestedTerms {
  maxPremiumUsd: number;
  maxPrice: number;
}

/** Daily budget and price cap from today's quote, rounded up to cents / basis points. */
export function suggestTerms(coverUsd: number, premiumUsd: number): SuggestedTerms {
  const avg = premiumUsd / coverUsd;
  const maxPrice = Math.min(0.99, Math.ceil(avg * HEADROOM * 10_000) / 10_000);
  // The program needs the max premium below the cover.
  const maxPremiumUsd = Math.min(Math.ceil(premiumUsd * HEADROOM * 100) / 100, Math.floor(coverUsd * maxPrice * 100) / 100, coverUsd - 0.01);
  return { maxPremiumUsd, maxPrice };
}

/** What the wallet approves: this plan's whole budget plus every other active plan's remaining budget. */
export function approvalUsd(
  thisPlan: { maxPremiumUsd: number; endTs: number },
  others: { maxPremiumUsd: number; endTs: number; active: boolean }[],
  now: number,
): number {
  const left = (p: { maxPremiumUsd: number; endTs: number }) => p.maxPremiumUsd * renewalsLeft(p.endTs, now);
  const raw = left(thisPlan) + others.filter((p) => p.active).reduce((s, p) => s + left(p), 0);
  return Math.round(raw * 1e6) / 1e6;
}
