import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

/** Only what the page promises: wallet, Telegram chat id, preferences, and which alerts were already sent. */
export interface Link {
  chatId: number;
  nearPct: number; // alert when price is within this % of the line
  linkedAt: number;
}
export interface Pending {
  wallet: string;
  nearPct: number;
  exp: number;
}
interface Data {
  links: Record<string, Link>;
  pending: Record<string, Pending>;
  sent: Record<string, number>; // dedupe key -> unix seconds
  offset: number; // Telegram getUpdates offset
}

export const DEFAULT_NEAR_PCT = 2;

export class AlertStore {
  private d: Data = { links: {}, pending: {}, sent: {}, offset: 0 };
  constructor(private file?: string) {
    if (file && existsSync(file)) {
      try {
        this.d = { ...this.d, ...JSON.parse(readFileSync(file, "utf8")) };
      } catch {
        /* unreadable file: start empty */
      }
    }
  }
  private save() {
    if (!this.file) return;
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.d));
    renameSync(tmp, this.file);
  }
  get persisted() {
    return !!this.file;
  }
  get offset() {
    return this.d.offset;
  }
  setOffset(n: number) {
    this.d.offset = n;
    this.save();
  }
  addPending(nonce: string, p: Pending, now: number) {
    for (const [k, v] of Object.entries(this.d.pending)) if (v.exp < now) Reflect.deleteProperty(this.d.pending, k);
    this.d.pending[nonce] = p;
    this.save();
  }
  /** Binds the chat to the wallet that signed this nonce; returns the wallet, or null if unknown or expired. */
  consume(nonce: string, chatId: number, now: number): string | null {
    const p = this.d.pending[nonce];
    if (!p || p.exp < now) return null;
    Reflect.deleteProperty(this.d.pending, nonce);
    this.d.links[p.wallet] = { chatId, nearPct: p.nearPct, linkedAt: now };
    this.save();
    return p.wallet;
  }
  get(wallet: string): Link | undefined {
    return this.d.links[wallet];
  }
  all(): [string, Link][] {
    return Object.entries(this.d.links);
  }
  setNear(wallet: string, nearPct: number) {
    const l = this.d.links[wallet];
    if (l) {
      l.nearPct = nearPct;
      this.save();
    }
  }
  unlinkChat(chatId: number): string[] {
    const gone = Object.entries(this.d.links).filter(([, l]) => l.chatId === chatId).map(([w]) => w);
    for (const w of gone) Reflect.deleteProperty(this.d.links, w);
    if (gone.length) this.save();
    return gone;
  }
  unlink(wallet: string) {
    if (this.d.links[wallet]) {
      Reflect.deleteProperty(this.d.links, wallet);
      this.save();
    }
  }
  /** True the first time a key is seen. Keys older than 3 days are forgotten. */
  once(key: string, now: number): boolean {
    if (this.d.sent[key]) return false;
    this.d.sent[key] = now;
    for (const [k, t] of Object.entries(this.d.sent)) if (now - t > 3 * 86400) Reflect.deleteProperty(this.d.sent, k);
    this.save();
    return true;
  }
}
