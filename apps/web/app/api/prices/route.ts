// Spot prices from Pyth Hermes. Runs on the server so HERMES_API_KEY never reaches the browser.
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const FEEDS = {
  SOL: "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
  BTC: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
  ETH: "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace",
} as const;

export async function GET() {
  const base = process.env.HERMES_URL || "https://hermes.pyth.network";
  const key = process.env.HERMES_API_KEY;
  const qs = Object.values(FEEDS).map((id) => `ids[]=${id}`).join("&");
  try {
    const res = await fetch(`${base}/v2/updates/price/latest?${qs}&parsed=true&encoding=hex`, {
      headers: key ? { Authorization: `Bearer ${key}` } : {},
      next: { revalidate: 5 },
    });
    if (!res.ok) return NextResponse.json({ error: "hermes" }, { status: 502 });
    const body = (await res.json()) as { parsed: { id: string; price: { price: string; expo: number } }[] };
    const out: Record<string, number> = {};
    for (const [asset, id] of Object.entries(FEEDS)) {
      const p = body.parsed.find((x) => x.id.replace(/^0x/, "") === id);
      if (p) out[asset] = Number(p.price.price) * 10 ** p.price.expo;
    }
    if (Object.keys(out).length !== 3) return NextResponse.json({ error: "missing feeds" }, { status: 502 });
    return NextResponse.json(out, { headers: { "Cache-Control": "public, s-maxage=5" } });
  } catch {
    return NextResponse.json({ error: "hermes" }, { status: 502 });
  }
}
