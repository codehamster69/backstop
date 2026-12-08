// Server-only loader for the "Cover my perp" Action: mainnet positions (read only) + devnet lines and quotes.
import { PublicKey } from "@solana/web3.js";
import { getPerpPositions, PositionsError } from "@backstop/positions";
import type { PerpPosition } from "@backstop/core";
import { clientFor, serverConnection, spotPrice } from "./coverServer";
import { PYTH_FEEDS } from "./pythFeeds";
import { MAX_POSITIONS, noLineReason, perpSizes, pickPerpLine, type PerpOffer } from "./perpAction";

const MAINNET_FALLBACKS = ["https://api.mainnet-beta.solana.com"];

export class WalletError extends Error {}

/** Open Jupiter Perps positions of `wallet` on mainnet: MAINNET_RPC_URL first, then the public RPC. */
export async function mainnetPositions(wallet: string): Promise<PerpPosition[]> {
  try {
    new PublicKey(wallet);
  } catch {
    throw new WalletError("That does not look like a Solana wallet address.");
  }
  const urls = [process.env.MAINNET_RPC_URL, ...MAINNET_FALLBACKS].filter((u): u is string => !!u);
  let last: unknown;
  for (const rpcUrl of urls) {
    try {
      return await getPerpPositions(wallet, { rpcUrl });
    } catch (e) {
      if (e instanceof PositionsError && e.code === "INVALID_WALLET") throw new WalletError("That does not look like a Solana wallet address.");
      last = e;
    }
  }
  throw last instanceof Error ? last : new Error("positions unavailable");
}

/** Every position of `wallet` with its line and priced sizes (devnet), largest positions first. */
export async function loadOffers(wallet: string): Promise<PerpOffer[]> {
  const positions = (await mainnetPositions(wallet)).sort((a, b) => b.sizeUsd - a.sizeUsd);
  if (positions.length === 0) return [];
  const client = clientFor(serverConnection(), PublicKey.default);
  const now = Math.floor(Date.now() / 1000);
  const markets = (await client.fetchTouchMarkets()).filter((m) => !m.resolved && !m.touched && m.endTs > now);
  const live = new Set(markets.map((m) => m.asset));
  const paused = (Object.keys(PYTH_FEEDS) as string[]).filter((a) => !live.has(a as never));
  const spots = new Map<string, number | null>();
  const spotOf = async (asset: PerpPosition["asset"]) => {
    if (!spots.has(asset)) spots.set(asset, await spotPrice(asset).catch(() => null));
    return spots.get(asset) ?? null;
  };
  return Promise.all(
    positions.slice(0, MAX_POSITIONS + 2).map(async (pos): Promise<PerpOffer> => {
      const spot = await spotOf(pos.asset);
      const market = spot ? pickPerpLine(pos, markets, spot, now) : null;
      if (!market) return { pos, market: null, sizes: [], reason: noLineReason(pos, paused) };
      const max = await client.maxCoverTokens(market, 100_000);
      const sizes = (
        await Promise.all(perpSizes(pos, max).map(async (size) => ({ size, premium: await client.quoteCover(market, size).then((q) => q.premiumUsd, () => null) })))
      ).filter((s): s is { size: number; premium: number } => s.premium !== null);
      return { pos, market, sizes, reason: sizes.length ? undefined : "its line has no depth left right now" };
    }),
  );
}
