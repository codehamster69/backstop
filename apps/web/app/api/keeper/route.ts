// Proxies the hosted keeper's GET /health so the browser never needs its address. Server only.
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const base = process.env.KEEPER_HEALTH_URL;
  if (!base) return NextResponse.json({ error: "KEEPER_HEALTH_URL is not set" }, { status: 503 });
  try {
    const res = await fetch(`${base.replace(/\/$/, "")}/health`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    // The keeper answers 503 with a full body when degraded; pass the body through either way.
    const body = await res.json();
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "keeper unreachable" }, { status: 502 });
  }
}
