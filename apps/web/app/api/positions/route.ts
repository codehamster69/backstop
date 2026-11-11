// Jupiter Perps positions of a mainnet wallet. Runs on the server: public mainnet RPCs refuse
// getProgramAccounts from browsers, and a paid RPC key (MAINNET_RPC_URL) stays off the client.
import { NextResponse } from "next/server";
import { getPerpPositions, PositionsError } from "@backstop/positions";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const FALLBACKS = ["https://api.mainnet-beta.solana.com"];
const FRIENDLY = "We could not read positions right now. Try again in a moment, or use Enter manually.";

export async function GET(req: Request) {
  const wallet = new URL(req.url).searchParams.get("wallet")?.trim() ?? "";
  const urls = [process.env.MAINNET_RPC_URL, ...FALLBACKS].filter((u): u is string => !!u);
  for (const [i, rpcUrl] of urls.entries()) {
    try {
      const positions = await getPerpPositions(wallet, { rpcUrl });
      // `source` says which RPC answered, never the URL: primary is MAINNET_RPC_URL, fallback is the public RPC.
      const source = process.env.MAINNET_RPC_URL && i === 0 ? "primary" : "fallback";
      return NextResponse.json({ positions, source }, { headers: { "Cache-Control": "private, max-age=10" } });
    } catch (e) {
      if (e instanceof PositionsError && e.code === "INVALID_WALLET") {
        return NextResponse.json({ error: "That does not look like a Solana wallet address." }, { status: 400 });
      }
    }
  }
  return NextResponse.json({ error: FRIENDLY }, { status: 502 });
}
