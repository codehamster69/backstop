// Solana Action: buy cover in one tap. GET = metadata, POST = unsigned buy transaction.
import { NextResponse } from "next/server";
import { PublicKey } from "@solana/web3.js";
import { actionHeaders, buildActionGet, buildCoverTransaction, parseAmount, SIZES } from "@/lib/coverAction";
import { clientFor, resolveMarket, serverConnection } from "@/lib/coverServer";
import { usd } from "@/lib/format";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const err = (message: string, status = 400) => NextResponse.json({ message }, { status, headers: actionHeaders() });

export function OPTIONS() {
  return new Response(null, { headers: actionHeaders() });
}

export async function GET(req: Request, { params }: { params: { market: string } }) {
  try {
    const client = clientFor(serverConnection(), PublicKey.default);
    const market = await resolveMarket(params.market, client);
    if (!market) return err("This cover line is closed or does not exist. Open backstop.hokora.xyz/markets for live lines.", 404);
    const maxCover = await client.maxCoverTokens(market, 100_000);
    const sizes = await Promise.all(
      (SIZES.some((x) => x <= maxCover) ? [...SIZES] : maxCover >= 1 ? [Math.floor(maxCover)] : []).map(async (size) => ({ size, premium: await client.quoteCover(market, size).then((q) => q.premiumUsd, () => null) })),
    );
    const origin = new URL(req.url).origin;
    return NextResponse.json(buildActionGet({ origin, key: params.market, market, sizes, maxCover }), { headers: { ...actionHeaders(), "Cache-Control": "public, s-maxage=10" } });
  } catch {
    return err("Could not load this line. Try again in a moment.", 502);
  }
}

export async function POST(req: Request, { params }: { params: { market: string } }) {
  try {
    const body = (await req.json().catch(() => null)) as { account?: string } | null;
    let account: PublicKey;
    try {
      account = new PublicKey(body?.account ?? "");
    } catch {
      return err("Missing or invalid wallet address.");
    }
    const amount = parseAmount(new URL(req.url).searchParams.get("amount"));
    if (amount === null) return err("Enter an amount of at least 1 USDC.");
    const conn = serverConnection();
    const client = clientFor(conn, account);
    const market = await resolveMarket(params.market, client);
    if (!market) return err("This cover line is closed or does not exist.", 404);
    const max = await client.maxCoverTokens(market, 100_000);
    if (amount > max) return err(`This line can fill at most ${usd(max, 0)} of cover right now.`);
    const quote = await client.quoteCover(market, amount);
    const config = await client.fetchConfig();
    const { getAssociatedTokenAddressSync, getAccount } = await import("@solana/spl-token");
    const bal = await getAccount(conn, getAssociatedTokenAddressSync(config.collateralMint, account, true)).then((a) => Number(a.amount) / 1e6, () => 0);
    if (bal < quote.premiumUsd) return err(`You need ${usd(quote.premiumUsd)} of test USDC for this cover. Get some free at ${new URL(req.url).origin}/try.`);
    const { transaction } = await buildCoverTransaction(client, market, amount, account, await conn.getLatestBlockhash("confirmed"));
    return NextResponse.json(
      { type: "transaction", transaction, message: `Cover of ${usd(amount, 0)} for ${usd(quote.premiumUsd)}. It pays automatically if the line is touched.` },
      { headers: actionHeaders() },
    );
  } catch (e) {
    return err(e instanceof Error && /liquidity/.test(e.message) ? e.message : "Could not build the transaction. Try a smaller amount.", 502);
  }
}
