import type { TouchMarketView } from "@backstop/core";
import { price } from "./format";

type MarketLike = Pick<TouchMarketView, "asset" | "direction" | "barrier">;

/** "SOL touches $141.00 or lower" / "BTC touches $112,100 or higher". */
export function marketSentence(m: MarketLike): string {
  return `${m.asset} touches ${price(m.barrier)} ${m.direction === "down" ? "or lower" : "or higher"}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Unix seconds -> "Nov 18, 08:00 UTC" (brand date format). */
export function dateLabel(ts: number): string {
  const d = new Date(ts * 1000);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${hh}:${mm} UTC`;
}

/** Signed percent with one decimal: -4.9%, +5.2%. */
export function signedPct(frac: number): string {
  if (!Number.isFinite(frac)) return "–";
  const v = frac * 100;
  return `${v > 0 ? "+" : ""}${v.toFixed(1)}%`;
}
