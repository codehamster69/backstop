import type { Asset, JobResult, KeeperDeps, PriceUpdate } from "../types.js";
import { crosses, guarded, newResult } from "../util.js";
import { recordIfNeeded } from "./touch.js";

/** watchTouches: compare the latest Hermes price with each live market's barrier and record crossings. */
export async function watchTouches(deps: KeeperDeps): Promise<JobResult> {
  const res = newResult("watchTouches");
  const now = deps.now();
  const markets = (await deps.client.fetchTouchMarkets()).filter(
    (m) => !m.touched && !m.resolved && m.startTs <= now && now <= m.endTs && deps.config.assets.includes(m.asset),
  );
  const latest = new Map<Asset, PriceUpdate | null>();
  for (const m of markets) {
    if (!latest.has(m.asset)) {
      latest.set(m.asset, (await guarded(deps, res, `fetch ${m.asset} price`, undefined, () => deps.prices.latest(m.asset))) ?? null);
    }
    const u = latest.get(m.asset);
    if (!u || !crosses(m, u.price)) continue;
    // The update must itself lie inside the window, which `now` guarantees for the latest price.
    await guarded(deps, res, "record touch", m.address, () => recordIfNeeded(deps, res, m, u, "latest price"));
  }
  return res;
}
