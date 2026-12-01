import { PublicKey } from "@solana/web3.js";
import { isUnavailable } from "./hermes.js";
import type { JobResult, KeeperDeps, TouchMarketView } from "./types.js";

export const pk = (s: string) => new PublicKey(s);
export const short = (s: string) => `${s.slice(0, 4)}…${s.slice(-4)}`;

export function newResult(job: string): JobResult {
  return { job, done: 0, skipped: 0, failed: 0 };
}

export const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Runs `fn`, logs a failure with the market address, never throws. Returns undefined on failure. */
export async function guarded<T>(
  deps: KeeperDeps,
  res: JobResult,
  what: string,
  market: string | undefined,
  fn: () => Promise<T>,
): Promise<T | undefined> {
  try {
    return await fn();
  } catch (e) {
    if (isUnavailable(e)) {
      // A source that cannot serve (refused key, stale on-chain feed) is a known gap, not a failed tick.
      res.skipped++;
      deps.log.warn(`${res.job}: ${what} skipped`, { market, reason: msg(e) });
      return undefined;
    }
    res.failed++;
    deps.state.health?.noteError(deps.now(), `${res.job}: ${what}: ${msg(e)}`);
    deps.log.error(`${res.job}: ${what} failed`, { market, error: msg(e) });
    return undefined;
  }
}

/** True when `price` has crossed the barrier for the market's direction. */
export function crosses(m: Pick<TouchMarketView, "direction" | "barrier">, price: number): boolean {
  return m.direction === "down" ? price <= m.barrier : price >= m.barrier;
}

/** Same check on a candle: did the minute's extreme reach the barrier? */
export function candleCrosses(m: Pick<TouchMarketView, "direction" | "barrier">, c: { low: number; high: number }) {
  return m.direction === "down" ? c.low <= m.barrier : c.high >= m.barrier;
}

export const ASSET_TICK = { SOL: 0.5, BTC: 100, ETH: 5 } as const;
