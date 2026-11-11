import type { HistoryRecord } from "./parse";

const esc = (v: string | number | undefined) => {
  const s = v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export interface CsvRow {
  record: HistoryRecord;
  action: string;
  market: string;
  url: string;
}

export function toCsv(rows: CsvRow[]): string {
  const head = ["time_utc", "action", "market", "size", "price_usdc", "net_usdc", "signature", "solscan"];
  const lines = rows.map(({ record: r, action, market, url }) =>
    [
      r.blockTime ? new Date(r.blockTime * 1000).toISOString() : "",
      action,
      market,
      r.tokens,
      r.price === undefined ? "" : r.price.toFixed(4),
      r.usdc.toFixed(2),
      r.signature,
      url,
    ]
      .map(esc)
      .join(","),
  );
  return [head.join(","), ...lines].join("\n") + "\n";
}
