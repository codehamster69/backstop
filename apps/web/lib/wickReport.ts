import report from "./wick-report.json";

export interface WickRow {
  asset: string;
  side: "long" | "short";
  leverage: number;
  days: number;
  touched: number;
  backIn1h: number;
  backIn24h: number;
  avgPremiumPerUsd: number;
  premiumsPaid: number;
  coverPaid: number;
}

export const wick = report as { generatedAt: string; window: { firstOpenUtc: string; lastOpenUtc: string; days: number }; source: string; method: string[]; rows: WickRow[] };

export function wickRow(asset: string, side: "long" | "short", leverage: number): WickRow {
  const r = wick.rows.find((x) => x.asset === asset && x.side === side && x.leverage === leverage);
  if (!r) throw new Error(`no wick row for ${asset} ${side} ${leverage}x`);
  return r;
}

/** One plain sentence for the line under the hero. Every number comes from wick-report.json. */
export function wickSentence(r: WickRow): string {
  const back = r.backIn1h;
  return `In the last ${r.days} days a ${r.leverage}x ${r.asset} ${r.side} opened at 08:00 UTC reached its liquidation price on ${r.touched} days. On ${back} of them the price was back on the safe side an hour later.`;
}

/** Cover cost over the window against what it would have paid, per 1 USD of cover bought each day. */
export function wickCost(r: WickRow): { spent: number; paid: number } {
  return { spent: r.premiumsPaid, paid: r.coverPaid };
}
