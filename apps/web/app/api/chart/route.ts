// Price history for the Markets chart, from the Pyth Pro history API (the same oracle that settles markets).
// Runs on the server so HERMES_API_KEY never reaches the browser.
import { NextResponse, type NextRequest } from "next/server";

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
  try {
    const r = await fetch(url, { headers: key ? { Authorization: `Bearer ${key}` } : {}, next: { revalidate: 20 } });
    if (!r.ok) return NextResponse.json({ error: "history" }, { status: 502 });
    const j = (await r.json()) as { s?: string; t?: number[]; c?: number[] };
    if (j.s !== "ok" || !j.t || !j.c) return NextResponse.json({ error: "history" }, { status: 502 });
    const points = j.t.map((t, i) => [t, j.c![i]]);
    return NextResponse.json({ points }, { headers: { "Cache-Control": "public, s-maxage=20, stale-while-revalidate=60" } });
  } catch {
    return NextResponse.json({ error: "history" }, { status: 502 });
  }
}
