// Usage and resolve transactions for the landing proof panel. Walks transaction history, so the result is
// cached in memory and at the edge. Everything comes from the chain.
import { NextResponse } from "next/server";
import { Connection } from "@solana/web3.js";
import { BackstopClient, BACKSTOP_PROGRAM_ID, PM_AMM_PROGRAM_ID, readOnlyWallet } from "@backstop/sdk";
import { CLUSTER } from "@/lib/config";
import { ourWallets } from "@/lib/ours";
import { scanUsage, type Usage } from "@/lib/usage";
import { devnetRpcUrls, withRpcFailover } from "@/lib/priceFallback";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const TTL_MS = 5 * 60_000;
const DEFAULT_RPC = { devnet: "https://api.devnet.solana.com", "mainnet-beta": "https://api.mainnet-beta.solana.com" };
let cached: { at: number; usage: Usage } | null = null;
let inflight: Promise<Usage> | null = null;

async function load(): Promise<Usage> {
  // HW02: PROOF_RPC_URL may be a comma-separated list; the public RPC is always last.
  return withRpcFailover(CLUSTER === "devnet" ? devnetRpcUrls() : [process.env.PROOF_RPC_URL || DEFAULT_RPC[CLUSTER]], (conn) => loadWith(conn));
}

async function loadWith(conn: Connection): Promise<Usage> {
  const client = new BackstopClient(conn, readOnlyWallet(BACKSTOP_PROGRAM_ID) as never, { cluster: CLUSTER });
  const [markets, config] = await Promise.all([client.fetchTouchMarkets(), client.fetchConfig()]);
  return scanUsage({
    conn,
    backstopProgram: BACKSTOP_PROGRAM_ID,
    pmAmmProgram: PM_AMM_PROGRAM_ID,
    collateralMint: config.collateralMint.toBase58(),
    markets: markets.map((m) => ({ pmMarket: m.pmMarket, touchMarket: m.address, resolved: m.resolved, touched: m.touched })),
    ours: ourWallets(),
  });
}

export async function GET() {
  try {
    if (!cached || Date.now() - cached.at > TTL_MS) {
      inflight ??= load().finally(() => (inflight = null));
      cached = { at: Date.now(), usage: await inflight };
    }
    const u = cached.usage;
    return NextResponse.json(u, { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } });
  } catch {
    return NextResponse.json({ error: "usage" }, { status: 502 });
  }
}
