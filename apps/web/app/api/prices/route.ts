// Spot prices from Pyth Hermes. Runs on the server so HERMES_API_KEY never reaches the browser.
import { NextResponse } from "next/server";
import { PYTH_FEEDS } from "@/lib/pythFeeds";
import { fallbackSpots } from "@/lib/priceFallback";

export const dynamic = "force-dynamic";

const FEEDS = PYTH_FEEDS;

/** Hermes refused or failed: Pyth on chain where fresh, then Coinbase (display only). */
async function fallback() {
  const { prices, sources } = await fallbackSpots();
  if (Object.keys(prices).length !== 3) return NextResponse.json({ error: "hermes" }, { status: 502 });
  return NextResponse.json(prices, {
    headers: { "Cache-Control": "public, s-maxage=5", "x-price-source": Object.entries(sources).map(([a, s]) => `${a}=${s}`).join(",") },
  });
}

export async function GET() {
  const base = process.env.HERMES_URL || "https://hermes.pyth.network";
  const key = process.env.HERMES_API_KEY;
  const qs = Object.values(FEEDS).map((id) => `ids[]=${id}`).join("&");
  try {
    const res = await fetch(`${base}/v2/updates/price/latest?${qs}&parsed=true&encoding=hex`, {
      headers: key ? { Authorization: `Bearer ${key}` } : {},
      next: { revalidate: 5 },
    });
    if (!res.ok) return fallback();
    const body = (await res.json()) as { parsed: { id: string; price: { price: string; expo: number } }[] };
    const out: Record<string, number> = {};
    for (const [asset, id] of Object.entries(FEEDS)) {
      const p = body.parsed.find((x) => x.id.replace(/^0x/, "") === id);
      if (p) out[asset] = Number(p.price.price) * 10 ** p.price.expo;
    }
    if (Object.keys(out).length !== 3) return fallback();
    return NextResponse.json(out, { headers: { "Cache-Control": "public, s-maxage=5" } });
  } catch {
    return fallback().catch(() => NextResponse.json({ error: "hermes" }, { status: 502 }));
  }
}
