import type { Logger } from "../types.js";
import { AlertStore } from "./store.js";
import { WELCOME, paidMsg } from "./messages.js";
import type { Asset } from "../types.js";

/** Telegram side of the personal alerts: sends messages and answers the bot's own commands. Never throws. */
export class AlertsService {
  constructor(
    readonly store: AlertStore,
    private token: string,
    readonly botName: string,
    private log: Logger,
    readonly cluster = "devnet",
    private fetchFn: typeof fetch = fetch,
  ) {}

  private async api(method: string, body: Record<string, unknown>): Promise<{ ok: boolean; result?: unknown }> {
    try {
      const res = await this.fetchFn(`https://api.telegram.org/bot${this.token}/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      return (await res.json()) as { ok: boolean; result?: unknown };
    } catch (e) {
      this.log.warn("alerts: telegram call failed", { method, error: e instanceof Error ? e.message : String(e) });
      return { ok: false };
    }
  }

  async send(chatId: number, text: string): Promise<boolean> {
    const r = await this.api("sendMessage", { chat_id: chatId, text, disable_web_page_preview: true });
    return r.ok;
  }

  /** Sends to the chat linked to `wallet`, if any. */
  async notify(wallet: string, text: string): Promise<boolean> {
    const l = this.store.get(wallet);
    return l ? this.send(l.chatId, text) : false;
  }

  /** Payout hook: tell the holder they were paid. */
  async paid(wallet: string, p: { asset: Asset; barrier: number; usdc: number; seconds?: number; signature: string }): Promise<void> {
    if (this.store.get(wallet)) await this.notify(wallet, paidMsg(p, this.cluster));
  }

  /** Handles pending `/start <nonce>`, `/stop` and `/status` messages sent to the bot. */
  async poll(now: number): Promise<void> {
    const r = await this.api("getUpdates", { offset: this.store.offset + 1, timeout: 0, allowed_updates: ["message"] });
    const updates = (r.result as { update_id: number; message?: { chat: { id: number; type: string }; text?: string } }[] | undefined) ?? [];
    for (const u of updates) {
      this.store.setOffset(u.update_id);
      const m = u.message;
      if (!m?.text || m.chat.type !== "private") continue;
      const [cmd, arg] = m.text.trim().split(/\s+/);
      if (cmd === "/start" && arg) {
        const wallet = this.store.consume(arg, m.chat.id, now);
        await this.send(
          m.chat.id,
          wallet ? `${WELCOME}\nWallet ${wallet.slice(0, 4)}…${wallet.slice(-4)}.` : "That link expired or was already used. Open the alerts page and link again.",
        );
      } else if (cmd === "/start") {
        await this.send(m.chat.id, "Open the alerts page on the Backstop site, sign with your wallet and use the link it gives you.");
      } else if (cmd === "/stop") {
        const gone = this.store.unlinkChat(m.chat.id);
        await this.send(m.chat.id, gone.length ? "Unlinked. No more alerts." : "Nothing was linked to this chat.");
      } else if (cmd === "/status") {
        const mine = this.store.all().filter(([, l]) => l.chatId === m.chat.id);
        await this.send(m.chat.id, mine.length ? mine.map(([w, l]) => `${w.slice(0, 4)}…${w.slice(-4)}: alert within ${l.nearPct}% of a line`).join("\n") : "Nothing is linked to this chat.");
      }
    }
  }
}

export function alertsFromEnv(env: Record<string, string | undefined>, log: Logger): AlertsService | null {
  const token = env.TELEGRAM_BOT_TOKEN;
  if (!token) return null;
  const store = new AlertStore(env.ALERTS_FILE || undefined);
  return new AlertsService(
    store,
    token,
    env.TELEGRAM_BOT_USERNAME || "backstopsolbot",
    log,
    env.NEXT_PUBLIC_CLUSTER === "mainnet-beta" ? "mainnet-beta" : "devnet",
  );
}
