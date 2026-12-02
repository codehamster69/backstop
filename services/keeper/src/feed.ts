import type { Asset, Direction, Logger } from "./types.js";

/** Public live proof feed: one plain sentence per touch, payout at the touch and resolution. */

export type FeedEvent =
  | { kind: "touch"; asset: Asset; direction: Direction; barrier: number; price?: number; signature?: string; market: string }
  | { kind: "payout"; asset: Asset; barrier: number; usdc: number; seconds?: number; signature: string; market: string }
  | { kind: "resolved"; asset: Asset; direction: Direction; barrier: number; touched: boolean; market: string };

export interface FeedSink {
  post(e: FeedEvent): Promise<void>;
}

const usd = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 0 : 2 });
const verb = (d: Direction) => (d === "down" ? "fell to" : "rose to");

export function explorerTx(sig: string, cluster = "devnet"): string {
  return `https://explorer.solana.com/tx/${sig}?cluster=${cluster}`;
}
export function explorerAddr(addr: string, cluster = "devnet"): string {
  return `https://explorer.solana.com/address/${addr}?cluster=${cluster}`;
}

/** Plain text (no markup): one sentence plus a link. */
export function formatEvent(e: FeedEvent, cluster = "devnet"): string {
  switch (e.kind) {
    case "touch": {
      const at = e.price ? ` (${usd(e.price)})` : "";
      const link = e.signature ? explorerTx(e.signature, cluster) : explorerAddr(e.market, cluster);
      return `${e.asset} ${verb(e.direction)} the $${usd(e.barrier)} line${at}: the touch is recorded on chain. ${link}`;
    }
    case "payout": {
      const secs = e.seconds !== undefined && e.seconds >= 0 ? ` ${Math.round(e.seconds)} seconds after the touch` : "";
      return `$${usd(e.usdc)} paid to a cover holder on the $${usd(e.barrier)} ${e.asset} line${secs}. ${explorerTx(e.signature, cluster)}`;
    }
    case "resolved":
      return e.touched
        ? `The ${e.asset} $${usd(e.barrier)} market resolved YES: the line was touched. ${explorerAddr(e.market, cluster)}`
        : `The ${e.asset} $${usd(e.barrier)} market resolved NO: the line was never touched. ${explorerAddr(e.market, cluster)}`;
  }
}

/** Telegram Bot API sender. Channel is `@name` or a numeric chat id. Never throws. */
export class TelegramFeed implements FeedSink {
  constructor(
    private token: string,
    private channel: string,
    private log: Logger,
    private cluster = "devnet",
    private fetchFn: typeof fetch = fetch,
  ) {}
  async post(e: FeedEvent): Promise<void> {
    try {
      const res = await this.fetchFn(`https://api.telegram.org/bot${this.token}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: this.channel, text: formatEvent(e, this.cluster), disable_web_page_preview: true }),
      });
      if (!res.ok) this.log.warn("feed: telegram rejected the message", { status: res.status });
    } catch (err) {
      this.log.warn("feed: telegram send failed", { error: err instanceof Error ? err.message : String(err) });
    }
  }
}

/** Builds the sink from env, or null when the feed is not configured. */
export function feedFromEnv(env: Record<string, string | undefined>, log: Logger): FeedSink | null {
  const token = env.TELEGRAM_BOT_TOKEN;
  const channel = env.TELEGRAM_FEED_CHANNEL;
  if (!token || !channel) return null;
  return new TelegramFeed(token, channel, log, env.NEXT_PUBLIC_CLUSTER === "mainnet-beta" ? "mainnet-beta" : "devnet");
}
