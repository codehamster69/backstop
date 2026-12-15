// Keeper status for /status. Proxies the hosted keeper's GET /health when it answers with a real
// health body; otherwise reads the keeper wallet's recent transactions from the chain. Server only.
import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { KEEPER_WALLET, normalizeHealth, summarizeSignatures, type KeeperStatus } from "@/lib/keeperHealth";
import { devnetRpcUrls, withRpcFailover } from "@/lib/priceFallback";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

async function fromHealth(): Promise<KeeperStatus | null> {
  const base = process.env.KEEPER_HEALTH_URL;
  if (!base) return null;
  try {
    const res = await fetch(`${base.replace(/\/$/, "")}/health`, { cache: "no-store", signal: AbortSignal.timeout(6000) });
    // The keeper answers 503 with a full body when degraded, so the body decides, not the status code.
    const health = normalizeHealth(await res.json());
    return health ? { source: "health", health } : null;
  } catch {
    return null;
  }
}

async function fromChain(): Promise<KeeperStatus> {
  const wallet = process.env.KEEPER_WALLET || KEEPER_WALLET;
  const key = new PublicKey(wallet);
  const now = Math.floor(Date.now() / 1000);
  const [sigs, lamports] = await withRpcFailover(devnetRpcUrls(), (c) =>
    Promise.all([c.getSignaturesForAddress(key, { limit: 200 }, "confirmed"), c.getBalance(key, "confirmed")]),
  );
  return { source: "chain", chain: { wallet, sol: lamports / 1e9, ...summarizeSignatures(sigs, now) } };
}

export async function GET() {
  const health = await fromHealth();
  if (health) return NextResponse.json(health, { headers: NO_STORE });
  try {
    return NextResponse.json(await fromChain(), { headers: NO_STORE });
  } catch {
    return NextResponse.json({ error: "keeper status unavailable" }, { status: 502, headers: NO_STORE });
  }
}
