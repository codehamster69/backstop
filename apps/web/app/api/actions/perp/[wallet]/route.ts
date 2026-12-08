// "Cover my perp" for one wallet (share links /perp/<wallet>): the card with one-tap cover per position.
import { NextResponse } from "next/server";
import { actionHeaders } from "@/lib/coverAction";
import { buildPerpAction } from "@/lib/perpAction";
import { loadOffers, WalletError } from "@/lib/perpServer";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const err = (message: string, status = 400) => NextResponse.json({ message }, { status, headers: actionHeaders() });

export function OPTIONS() {
  return new Response(null, { headers: actionHeaders() });
}

export async function GET(req: Request, { params }: { params: { wallet: string } }) {
  try {
    const action = buildPerpAction({ origin: new URL(req.url).origin, wallet: params.wallet, offers: await loadOffers(params.wallet) });
    return NextResponse.json(action, { headers: { ...actionHeaders(), "Cache-Control": "public, s-maxage=15" } });
  } catch (e) {
    if (e instanceof WalletError) return err(e.message);
    return err("Could not read positions right now. Try again in a moment.", 502);
  }
}
