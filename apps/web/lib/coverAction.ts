// Solana Actions (Blinks) for one-tap cover. Pure helpers plus a small server loader; the routes stay thin.
import { Transaction, PublicKey, type TransactionInstruction } from "@solana/web3.js";
import { selectCoverMarket, type Asset, type CoverQuote, type PerpPosition, type TouchMarketView } from "@backstop/core";
import { price, usd } from "./format";
import { dateLabel, marketSentence } from "./marketText";

export const ACTION_VERSION = "2.1.3";
export const DEVNET_CHAIN = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";
export const MAINNET_CHAIN = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
export const SIZES = [10, 50, 100] as const;
export const SLIPPAGE_BPS = 100;
const MIN_LEAD_SECONDS = 3600; // a daily link skips lines that expire within the hour

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Action-Version, X-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
};

export function actionHeaders(chain = DEVNET_CHAIN): Record<string, string> {
  return { ...CORS_HEADERS, "X-Action-Version": ACTION_VERSION, "X-Blockchain-Ids": chain, "Content-Type": "application/json" };
}

export interface DailySlug {
  asset: Asset;
  leverage: number;
  side: "long" | "short";
}

/** "sol-daily-10x-long" -> SOL, 10x, long. Anything else is null. */
export function parseDailySlug(slug: string): DailySlug | null {
  const m = /^(sol|btc|eth)-daily-(\d{1,2})x-(long|short)$/i.exec(slug);
  if (!m) return null;
  const leverage = Number(m[2]);
  if (leverage < 2 || leverage > 50) return null;
  return { asset: m[1]!.toUpperCase() as Asset, leverage, side: m[3]!.toLowerCase() as "long" | "short" };
}

/**
 * The line a stable daily link points at right now: the nearest open market that sits at or beyond the
 * liquidation price of a position at that leverage (liq about 1/leverage from spot), expiring in the next ~day.
 */
export function resolveDaily(d: DailySlug, markets: TouchMarketView[], spot: number, now: number): TouchMarketView | null {
  const liqPrice = d.side === "long" ? spot * (1 - 1 / d.leverage) : spot * (1 + 1 / d.leverage);
  const pos: PerpPosition = { venue: "manual", asset: d.asset, side: d.side, sizeUsd: 1, collateralUsd: 1, entryPrice: spot, liqPrice, leverage: d.leverage };
  const usable = markets.filter((m) => m.endTs - now >= MIN_LEAD_SECONDS && m.endTs - now <= 36 * 3600 && m.liquidityUsd > 0);
  return selectCoverMarket(pos, usable, now);
}

export interface PricedSize {
  size: number;
  premium: number | null;
}

export interface ActionGet {
  type: "action";
  icon: string;
  title: string;
  description: string;
  label: string;
  links: { actions: Array<{ type: "transaction"; label: string; href: string; parameters?: Array<Record<string, unknown>> }> };
}

export function buildActionGet(opts: { origin: string; key: string; market: TouchMarketView; sizes: PricedSize[]; maxCover: number }): ActionGet {
  const { origin, key, market, sizes, maxCover } = opts;
  const base = `${origin}/api/actions/cover/${key}`;
  const buy = sizes
    .filter((s) => s.premium !== null && s.size <= maxCover)
    .map((s) => ({ type: "transaction" as const, label: `Cover ${usd(s.size, 0)} for ${usd(s.premium!)}`, href: `${base}?amount=${s.size}` }));
  const custom = {
    type: "transaction" as const,
    label: "Buy cover",
    href: `${base}?amount={amount}`,
    parameters: [{ name: "amount", label: "Cover in USDC (paid if the line is touched)", required: true, type: "number", min: 1, max: Math.max(1, Math.floor(maxCover)) }],
  };
  return {
    type: "action",
    icon: `${origin}/c/${key}/opengraph-image`,
    title: `Cover: ${marketSentence(market)}`,
    description: `If the ${market.asset} price touches ${price(market.barrier)} before ${dateLabel(market.endTs)}, your cover pays its full amount in USDC. The premium is the price today (${Math.round(market.yesPrice * 100)}% chance, 2% fee included). Devnet, test USDC only.`,
    label: "Buy cover",
    links: { actions: [...buy, custom] },
  };
}

export type CoverClient = {
  quoteCover(market: TouchMarketView, tokens: number): Promise<CoverQuote>;
  buyCoverInstructions(quote: CoverQuote, slippageBps: number, opts?: { autoPayout?: boolean }): Promise<TransactionInstruction[]>;
};

/** The unsigned buy transaction for `account`: the same instructions the site sends, nothing signed. */
export async function buildCoverTransaction(
  client: CoverClient,
  market: TouchMarketView,
  amount: number,
  account: PublicKey,
  blockhash: { blockhash: string; lastValidBlockHeight: number },
): Promise<{ transaction: string; quote: CoverQuote }> {
  const quote = await client.quoteCover(market, amount);
  const ixs = await client.buyCoverInstructions(quote, SLIPPAGE_BPS, { autoPayout: true });
  const tx = new Transaction({ feePayer: account, ...blockhash }).add(...ixs);
  return { transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"), quote };
}

/** Parses `amount`: a positive number with at most 2 decimals. */
export function parseAmount(raw: string | null): number | null {
  if (raw === null || raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1 || n > 100_000) return null;
  return Math.round(n * 100) / 100;
}
