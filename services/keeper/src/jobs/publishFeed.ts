import type { JobResult, KeeperDeps } from "../types.js";
import { guarded, newResult } from "../util.js";

/** Touches older than this are not announced after a restart (no flood of old news). */
export const FEED_MAX_AGE_SECS = 600;

/**
 * publishFeed: announce each newly touched and newly resolved market once. The first run after a
 * restart only records what exists (resolved markets are never replayed; touches younger than
 * FEED_MAX_AGE_SECS are announced). Payouts are announced from payoutTouched, where the signature is known.
 */
export async function publishFeed(deps: KeeperDeps): Promise<JobResult> {
  const res = newResult("publishFeed");
  const feed = deps.feed;
  if (!feed) return res;
  const now = deps.now();
  const st = (deps.state.feed ??= { touched: new Set(), resolved: new Set(), primed: false });
  const markets = await guarded(deps, res, "list markets", undefined, () => deps.client.fetchTouchMarkets());
  if (!markets) return res;
  for (const m of markets) {
    if (m.touched && !st.touched.has(m.address)) {
      st.touched.add(m.address);
      if (m.touchTime !== undefined && now - m.touchTime <= FEED_MAX_AGE_SECS) {
        await feed.post({ kind: "touch", asset: m.asset, direction: m.direction, barrier: m.barrier, price: m.touchPrice, market: m.address });
        res.done++;
      }
    }
    if (m.resolved && !st.resolved.has(m.address)) {
      st.resolved.add(m.address);
      if (st.primed) {
        await feed.post({ kind: "resolved", asset: m.asset, direction: m.direction, barrier: m.barrier, touched: m.touched, market: m.address });
        res.done++;
      }
    }
  }
  st.primed = true;
  return res;
}
