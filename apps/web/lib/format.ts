export function usd(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return "–";
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** Price with sensible decimals: BTC at 100,000 needs none, SOL needs two. */
export function price(n: number): string {
  return usd(n, n >= 10_000 ? 0 : 2);
}

export function num(n: number, digits = 2): string {
  return n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** 0.256 -> "25.6%" */
export function pct(frac: number, digits = 1): string {
  if (!Number.isFinite(frac)) return "–";
  return `${(frac * 100).toFixed(digits)}%`;
}

export function shortAddr(a: string, n = 4): string {
  return a.length <= n * 2 + 1 ? a : `${a.slice(0, n)}…${a.slice(-n)}`;
}

export function countdown(endTs: number, nowSec: number): string {
  let s = Math.floor(endTs - nowSec);
  if (s <= 0) return "expired";
  const d = Math.floor(s / 86400);
  s -= d * 86400;
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${s - m * 60}s`;
}

export function dateTime(ts: number): string {
  const iso = new Date(ts * 1000).toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

export type MarketStatus = "active" | "touched" | "resolved-yes" | "resolved-no" | "awaiting";

export function marketStatus(
  m: { touched: boolean; resolved: boolean; endTs: number },
  nowSec: number,
): MarketStatus {
  if (m.resolved) return m.touched ? "resolved-yes" : "resolved-no";
  if (m.touched) return "touched";
  if (m.endTs <= nowSec) return "awaiting";
  return "active";
}

export const STATUS_LABEL: Record<MarketStatus, string> = {
  active: "Active",
  touched: "Touched",
  "resolved-yes": "Resolved YES",
  "resolved-no": "Resolved NO",
  awaiting: "Awaiting resolution",
};

/** Signed distance from spot to a level, as a fraction of spot. */
export function distanceFrac(spot: number, level: number): number {
  return (level - spot) / spot;
}
