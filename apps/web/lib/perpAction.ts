// "Cover my perp" Action: reads a wallet's Jupiter Perps positions (mainnet, read only) and offers cover on the
// devnet line that touches before each liquidation price. Pure helpers; the route in app/api/actions/perp stays thin.
import { coverTokens, selectCoverMarket, type PerpPosition, type TouchMarketView } from "@backstop/core";
import { price, shortAddr, usd } from "./format";
import { dateLabel } from "./marketText";

const MIN_LEAD = 3600; // never offer a line with under an hour left
const ROOMY_LEAD = 6 * 3600; // prefer lines with at least six hours left, like Protect
export const MAX_POSITIONS = 3; // buttons stay readable in a feed
export const COVER_FRACTIONS = [0.25, 0.5] as const; // of the position's collateral

/**
 * The live line for `pos`: same asset, opposite direction, barrier strictly between spot and the liquidation price
 * (touches before liq, never past it), nearest to liq. Null when none qualifies.
 */
export function pickPerpLine(pos: PerpPosition, markets: TouchMarketView[], spot: number, now: number): TouchMarketView | null {
  if (!(spot > 0) || !(pos.liqPrice > 0)) return null;
  const long = pos.side === "long";
  if (long ? pos.liqPrice >= spot : pos.liqPrice <= spot) return null; // already at or past liquidation
  const inside = markets.filter(
    (m) =>
      m.endTs - now >= MIN_LEAD &&
      m.liquidityUsd > 0 &&
      (long ? m.barrier >= pos.liqPrice && m.barrier < spot : m.barrier <= pos.liqPrice && m.barrier > spot),
  );
  return selectCoverMarket(pos, inside.filter((m) => m.endTs - now >= ROOMY_LEAD), now) ?? selectCoverMarket(pos, inside, now);
}

/** Cover sizes from the position's collateral, capped at what the line can fill, whole dollars, at least $1, no repeats. */
export function perpSizes(pos: PerpPosition, maxCover: number): number[] {
  const cap = Math.floor(maxCover);
  if (cap < 1) return [];
  const out = new Set<number>();
  for (const f of COVER_FRACTIONS) out.add(Math.max(1, Math.min(cap, Math.floor(coverTokens(pos, f)))));
  return [...out].sort((a, b) => a - b);
}

export interface PerpOffer {
  pos: PerpPosition;
  market: TouchMarketView | null;
  /** Why there is no line, when market is null. */
  reason?: string;
  sizes: { size: number; premium: number }[];
}

const sideWord = (p: PerpPosition) => (p.side === "long" ? "long" : "short");
const posLabel = (p: PerpPosition) => `${p.asset} ${sideWord(p)} ${Math.round(p.leverage * 10) / 10}x`;

export const DEVNET_NOTE = "Positions are read from Solana mainnet, read only. Cover is bought on devnet with free test USDC.";

/** Why a position gets no button, in plain words. */
export function noLineReason(pos: PerpPosition, pausedAssets: readonly string[]): string {
  if (pausedAssets.includes(pos.asset)) return `${pos.asset} lines are paused while its price feed is down`;
  return "no live line sits between the price and its liquidation right now";
}

export interface PerpActionInput {
  origin: string;
  wallet: string;
  offers: PerpOffer[];
}

type Linked = { type: "transaction" | "post" | "external-link"; label: string; href: string; parameters?: unknown[] };

export interface ActionBody {
  type: "action";
  icon: string;
  title: string;
  description: string;
  label: string;
  disabled?: boolean;
  links?: { actions: Linked[] };
}

export function iconUrl(origin: string): string {
  return `${origin}/perp/opengraph-image`;
}

/** The first card: ask for a wallet, or use the connected one. */
export function buildPerpStart(origin: string): ActionBody {
  return {
    type: "action",
    icon: iconUrl(origin),
    title: "Cover my perp",
    description: `Paste a wallet with open Jupiter Perps positions, or use your connected wallet. Backstop finds the cover line that pays before each liquidation price, and you buy it in one tap. ${DEVNET_NOTE}`,
    label: "Find my perps",
    links: {
      actions: [
        { type: "post", label: "Use my connected wallet", href: `${origin}/api/actions/perp?self=1` },
        {
          type: "post",
          label: "Find my perps",
          href: `${origin}/api/actions/perp?wallet={wallet}`,
          parameters: [{ name: "wallet", label: "Wallet address with Jupiter Perps positions", required: true }],
        },
      ],
    },
  };
}

/** The card for one wallet: what it holds, the line for each position, and a buy button per size. */
export function buildPerpAction({ origin, wallet, offers }: PerpActionInput): ActionBody {
  const shown = offers.slice(0, MAX_POSITIONS);
  const buttons: Linked[] = [];
  const lines: string[] = [];
  for (const o of shown) {
    const head = `${posLabel(o.pos)}, size ${usd(o.pos.sizeUsd, 0)}, liquidation ${price(o.pos.liqPrice)}`;
    if (!o.market || o.sizes.length === 0) {
      lines.push(`${head}: ${o.reason ?? "no line can fill cover right now"}.`);
      continue;
    }
    lines.push(`${head}: cover pays if ${o.pos.asset} touches ${price(o.market.barrier)} before ${dateLabel(o.market.endTs)}, ahead of the liquidation.`);
    for (const s of o.sizes) {
      buttons.push({
        type: "transaction",
        label: `${o.pos.asset} ${sideWord(o.pos)}: cover ${usd(s.size, 0)} for ${usd(s.premium)}`,
        href: `${origin}/api/actions/cover/${o.market.address}?amount=${s.size}`,
      });
    }
  }
  if (offers.length > shown.length) lines.push(`${offers.length - shown.length} more on the site.`);
  const who = shortAddr(wallet, 4);
  const protect = `${origin}/?wallet=${wallet}`;
  if (offers.length === 0) {
    return {
      type: "action",
      icon: iconUrl(origin),
      title: `No open Jupiter perps on ${who}`,
      description: `This wallet has no open Jupiter Perps positions on mainnet. You can still try cover with free test USDC at ${origin}/try. ${DEVNET_NOTE}`,
      label: "Try Backstop",
      links: { actions: [{ type: "external-link", label: "Try Backstop with test USDC", href: `${origin}/api/actions/perp?go=try` }] },
    };
  }
  if (buttons.length === 0) {
    return {
      type: "action",
      icon: iconUrl(origin),
      title: `Cover for ${who}: no line right now`,
      description: `${lines.join(" ")} New lines are listed every day. ${DEVNET_NOTE}`,
      label: "Open Protect",
      links: { actions: [{ type: "external-link", label: "Open Protect", href: `${origin}/api/actions/perp?go=protect&wallet=${wallet}` }] },
    };
  }
  return {
    type: "action",
    icon: iconUrl(origin),
    title: `Cover my perp: ${shown.length === 1 ? posLabel(shown[0]!.pos) : `${shown.length} positions`} on ${who}`,
    description: `${lines.join(" ")} The cover pays its full amount in USDC at the touch. ${DEVNET_NOTE} Full view: ${protect}`,
    label: "Buy cover",
    links: { actions: buttons.slice(0, 6) },
  };
}
