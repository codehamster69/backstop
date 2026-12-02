import type { Asset, Direction } from "../types.js";
import { explorerAddr, explorerTx } from "../feed.js";

const usd = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 0 : 2 });
const side = (d: Direction) => (d === "down" ? "falls to" : "rises to");

export interface CoverInfo {
  asset: Asset;
  direction: Direction;
  barrier: number;
  tokens: number; // payout in USDC on a touch
  market: string;
}

/** Distance from the line in percent of price; negative once the price is past it. */
export function distancePct(direction: Direction, barrier: number, price: number): number {
  return direction === "down" ? ((price - barrier) / price) * 100 : ((barrier - price) / price) * 100;
}

export function nearMsg(c: CoverInfo, price: number, pct: number): string {
  return `${c.asset} is ${pct.toFixed(1)}% from your $${usd(c.barrier)} line (now $${usd(price)}). Your $${usd(c.tokens)} cover pays if it ${side(c.direction)} $${usd(c.barrier)}.`;
}
export function touchedMsg(c: CoverInfo, cluster = "devnet"): string {
  return `Your ${c.asset} $${usd(c.barrier)} line was touched. Your $${usd(c.tokens)} cover pays out. ${explorerAddr(c.market, cluster)}`;
}
export function paidMsg(c: { asset: Asset; barrier: number; usdc: number; seconds?: number; signature: string }, cluster = "devnet"): string {
  const s = c.seconds !== undefined && c.seconds >= 0 ? ` ${Math.round(c.seconds)} seconds after the touch` : "";
  return `You were paid $${usd(c.usdc)} on your ${c.asset} $${usd(c.barrier)} line${s}. ${explorerTx(c.signature, cluster)}`;
}
export function expiringMsg(c: CoverInfo, hours: number): string {
  return `Your ${c.asset} $${usd(c.barrier)} cover expires in about ${Math.max(1, Math.round(hours))} hours. If the line is not touched it lapses.`;
}
export const WELCOME =
  "Linked. I'll message you when the price gets near your line, when a line is touched, and when you are paid. Send /stop to unlink, /status to see what is linked.";
