// Solana Action "Cover my perp": GET asks for a wallet; POST reads its Jupiter perps (mainnet, read only) and
// chains to a card with one-tap cover buttons. The buttons post to the cover Action, so the buy is the HW03 one.
import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { actionHeaders } from "@/lib/coverAction";
import { buildPerpAction, buildPerpStart } from "@/lib/perpAction";
import { loadOffers, WalletError } from "@/lib/perpServer";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const err = (message: string, status = 400) => NextResponse.json({ message }, { status, headers: actionHeaders() });

export function OPTIONS() {
  return new Response(null, { headers: actionHeaders() });
}

export function GET(req: Request) {
  return NextResponse.json(buildPerpStart(new URL(req.url).origin), { headers: { ...actionHeaders(), "Cache-Control": "public, s-maxage=300" } });
}

export async function POST(req: Request) {
  const url = new URL(req.url);
  const origin = url.origin;
  const body = (await req.json().catch(() => null)) as { account?: string } | null;
  const go = url.searchParams.get("go");
  if (go === "try") return NextResponse.json({ type: "external-link", externalLink: `${origin}/try` }, { headers: actionHeaders() });
  if (go === "protect") {
    const w = url.searchParams.get("wallet") ?? "";
    return NextResponse.json({ type: "external-link", externalLink: `${origin}/?wallet=${encodeURIComponent(w)}` }, { headers: actionHeaders() });
  }
  const wallet = (url.searchParams.get("self") ? body?.account : url.searchParams.get("wallet"))?.trim() ?? "";
  try {
    new PublicKey(wallet);
  } catch {
    return err("Enter a Solana wallet address that holds Jupiter Perps positions.");
  }
  try {
    const action = buildPerpAction({ origin, wallet, offers: await loadOffers(wallet) });
    return NextResponse.json({ type: "post", links: { next: { type: "inline", action } } }, { headers: actionHeaders() });
  } catch (e) {
    if (e instanceof WalletError) return err(e.message);
    return err("Could not read positions right now. Try again in a moment.", 502);
  }
}
