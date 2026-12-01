// Price history for the Markets chart, from the Pyth Pro history API (the same oracle that settles markets).
// Runs on the server so HERMES_API_KEY never reaches the browser.
import { NextResponse, type NextRequest } from "next/server";

import { coinbaseCloses } from "@/lib/priceFallback";

export const dynamic = "force-dynamic";

/** Window and candle size per timeframe. */
const TF = {
  "15M": { secs: 900, res: 1 },
  "1H": { secs: 3600, res: 1 },
  "4H": { secs: 14400, res: 5 },
  "24H": { secs: 86400, res: 15 },
} as const;

export async function GET(req: NextRequest) {
  const asset = req.nextUrl.searchParams.get("asset") ?? "";
  const tf = req.nextUrl.searchParams.get("tf") ?? "";
  if (!["SOL", "BTC", "ETH"].includes(asset) || !(tf in TF)) return NextResponse.json({ error: "bad request" }, { status: 400 });
  const { secs, res } = TF[tf as keyof typeof TF];
  const base = (process.env.PYTH_HISTORY_URL || "https://pyth.dourolabs.app/v1").replace(/\/$/, "");
  const key = process.env.HERMES_API_KEY;
  const to = Math.floor(Date.now() / 1000);
  const url = `${base}/fixed_rate@200ms/history?symbol=${encodeURIComponent(`Crypto.${asset}/USD`)}&resolution=${res}&from=${to - secs}&to=${to}`;
  const cache = { "Cache-Control": "public, s-maxage=20, stale-while-revalidate=60" };
  try {
    const r = await fetch(url, { headers: key ? { Authorization: `Bearer ${key}` } : {}, next: { revalidate: 20 } });
    const j = r.ok ? ((await r.json()) as { s?: string; t?: number[]; c?: number[] }) : null;
    if (j && j.s === "ok" && j.t && j.c) return NextResponse.json({ points: j.t.map((t, i) => [t, j.c![i]]), source: "pyth" }, { headers: cache });
  } catch {
    /* fall through */
  }
  // HW02: the Pyth history API needs a paid key; Coinbase candles keep the chart drawn (display only).
  try {
    const points = await coinbaseCloses(asset as "SOL", to - secs, to, (res * 60) as 60 | 300 | 900);
    if (points.length) return NextResponse.json({ points, source: "coinbase" }, { headers: cache });
  } catch {
    /* fall through */
  }
  return NextResponse.json({ error: "history" }, { status: 502 });
}
