// Trial faucet rules (server only). The treasury's own transaction history is the ledger: every claim
// carries a memo "backstop-faucet v1 ip=<hash> w=<wallet>", so cooldowns and caps survive restarts and
// serverless cold starts with no database, and anyone can audit them on the explorer.

export const FAUCET_WINDOW_SECS = 24 * 3600;
export const MEMO_PREFIX = "backstop-faucet v1";

export interface FaucetLimits {
  /** Claims allowed per wallet per window. */
  perWallet: number;
  /** Claims allowed per IP (hashed) per window. */
  perIp: number;
  /** Claims allowed in total per window. */
  daily: number;
}

export const DEFAULT_LIMITS: FaucetLimits = { perWallet: 1, perIp: 3, daily: 60 };

export interface Claim {
  time: number; // unix seconds
  ip: string;
  wallet: string;
}

export function claimMemo(ipHash: string, wallet: string): string {
  return `${MEMO_PREFIX} ip=${ipHash} w=${wallet}`;
}

/** Reads one claim out of a signature's memo field (RPC wraps it as "[len] text"). Returns null for anything else. */
export function parseClaim(memo: string | null | undefined, time: number | null | undefined): Claim | null {
  if (!memo || !time) return null;
  const m = /backstop-faucet v1 ip=([0-9a-f]{1,32}) w=([1-9A-HJ-NP-Za-km-z]{32,44})/.exec(memo);
  return m ? { time, ip: m[1]!, wallet: m[2]! } : null;
}

export type Refusal = "wallet" | "ip" | "daily";

export interface Decision {
  ok: boolean;
  reason?: Refusal;
  /** When the refused caller may try again (unix seconds). */
  retryAt?: number;
  claimsInWindow: number;
}

/** Decides one claim against the claims of the last 24 hours. Pure. */
export function decide(now: number, wallet: string, ipHash: string, history: Claim[], limits: FaucetLimits = DEFAULT_LIMITS): Decision {
  const recent = history.filter((c) => now - c.time < FAUCET_WINDOW_SECS);
  const free = (list: Claim[], limit: number) => (list.length < limit ? undefined : [...list].sort((a, b) => a.time - b.time)[list.length - limit]!.time + FAUCET_WINDOW_SECS);
  const w = free(recent.filter((c) => c.wallet === wallet), limits.perWallet);
  if (w) return { ok: false, reason: "wallet", retryAt: w, claimsInWindow: recent.length };
  const ip = free(recent.filter((c) => c.ip === ipHash), limits.perIp);
  if (ip) return { ok: false, reason: "ip", retryAt: ip, claimsInWindow: recent.length };
  const d = free(recent, limits.daily);
  if (d) return { ok: false, reason: "daily", retryAt: d, claimsInWindow: recent.length };
  return { ok: true, claimsInWindow: recent.length };
}

export const REFUSAL_TEXT: Record<Refusal, string> = {
  wallet: "This wallet already claimed test funds in the last 24 hours. You can claim again in",
  ip: "This network already claimed the most it can in the last 24 hours. You can try again in",
  daily: "Today's test funds for everyone are used up. The trial refills within",
};

export function waitText(secs: number): string {
  const m = Math.max(1, Math.ceil(secs / 60));
  if (m < 90) return `${m} minute${m === 1 ? "" : "s"}`;
  return `${Math.round(m / 60)} hours`;
}
