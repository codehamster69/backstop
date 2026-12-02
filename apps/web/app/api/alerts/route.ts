// Proxies the personal-alerts API of the hosted keeper (HW05). Server only: the browser never sees the keeper's address.
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

function base(): string | null {
  const b = process.env.KEEPER_HEALTH_URL;
  return b ? b.replace(/\/$/, "") : null;
}

export async function GET(req: Request) {
  const b = base();
  if (!b) return NextResponse.json({ error: "alerts are not available" }, { status: 503 });
  const wallet = new URL(req.url).searchParams.get("wallet") ?? "";
  try {
    const res = await fetch(`${b}/alerts?wallet=${encodeURIComponent(wallet)}`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    return NextResponse.json(await res.json(), { status: res.status, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "alerts service unreachable" }, { status: 502 });
  }
}

export async function POST(req: Request) {
  const b = base();
  if (!b) return NextResponse.json({ error: "alerts are not available" }, { status: 503 });
  try {
    const body = await req.text();
    if (body.length > 4096) return NextResponse.json({ error: "too large" }, { status: 413 });
    const res = await fetch(`${b}/alerts`, { method: "POST", body, headers: { "content-type": "application/json" }, cache: "no-store", signal: AbortSignal.timeout(8000) });
    return NextResponse.json(await res.json(), { status: res.status, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "alerts service unreachable" }, { status: 502 });
  }
}
