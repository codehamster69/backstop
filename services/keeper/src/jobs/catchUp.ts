import type { Asset, Candle, JobResult, KeeperDeps, PriceUpdate, TouchMarketView } from "../types.js";
import { candleCrosses, crosses, guarded, newResult } from "../util.js";
import { recordIfNeeded } from "./touch.js";

const CHUNK = 24 * 3600; // Benchmarks request size
const MIN = 60;

/**
 * catchUp: for every untouched market that is open or in its grace period, look through Benchmarks
 * 1-minute candles since the last scan point for a low/high that reached the barrier, then find the
 * Hermes update inside that minute that actually crosses and post it. Covers keeper downtime.
 *
 * The scan point lives in `deps.state` (memory only). With no hint, a market is scanned from its
 * start, so a freshly started process still finds everything.
 */
export async function catchUp(deps: KeeperDeps): Promise<JobResult> {
  const res = newResult("catchUp");
  const now = deps.now();
  const { graceSecs } = await deps.client.fetchConfig();
  const markets = (await deps.client.fetchTouchMarkets()).filter(
    (m) => !m.touched && !m.resolved && m.startTs <= now && now <= m.endTs + graceSecs && deps.config.assets.includes(m.asset),
  );

  const byAsset = new Map<Asset, TouchMarketView[]>();
  for (const m of markets) byAsset.set(m.asset, [...(byAsset.get(m.asset) ?? []), m]);

  for (const [asset, group] of byAsset) {
    const from = Math.min(...group.map((m) => Math.max(m.startTs, deps.state.scanned.get(m.address) ?? 0)));
    const to = Math.min(now, Math.max(...group.map((m) => m.endTs)));
    const candles = await guarded(deps, res, `fetch ${asset} history`, undefined, async () => {
      const out: Candle[] = [];
      for (let t = from; t < to; t += CHUNK) out.push(...(await deps.history.candles(asset, 1, t, Math.min(to, t + CHUNK))));
      return out;
    });
    if (!candles) continue;

    for (const m of group) {
      const lo = Math.max(m.startTs, deps.state.scanned.get(m.address) ?? 0);
      const hit = candles.find((c) => c.t >= lo - (lo % MIN) && c.t <= m.endTs && c.t + MIN > m.startTs && candleCrosses(m, c));
      if (!hit) {
        // Everything up to the last complete candle is clean.
        deps.state.scanned.set(m.address, Math.max(lo, Math.min(to, m.endTs) - MIN));
        res.skipped++;
        continue;
      }
      await guarded(deps, res, "catch-up touch", m.address, async () => {
        const update = await findCrossingUpdate(deps, asset, m, hit.t);
        if (!update) {
          deps.log.warn("candle crossed the barrier but no Hermes update in that minute does", {
            market: m.address,
            minute: hit.t,
          });
          res.skipped++;
          return;
        }
        await recordIfNeeded(deps, res, m, update, "catch-up");
      });
    }
  }
  return res;
}

/** Walks the seconds of the minute starting at `minuteStart` until a Hermes update crosses the barrier and lies in the market window. */
async function findCrossingUpdate(
  deps: KeeperDeps,
  asset: Asset,
  m: TouchMarketView,
  minuteStart: number,
): Promise<PriceUpdate | null> {
  const seen = new Set<number>();
  for (let s = 0; s < MIN; s += 5) {
    // 5-second probes first, then fill the gaps if nothing was found.
    const u = await probe(deps, asset, m, minuteStart + s, seen);
    if (u) return u;
  }
  for (let s = 0; s < MIN; s++) {
    const u = await probe(deps, asset, m, minuteStart + s, seen);
    if (u) return u;
  }
  return null;
}

async function probe(deps: KeeperDeps, asset: Asset, m: TouchMarketView, ts: number, seen: Set<number>) {
  if (ts < m.startTs || ts > m.endTs) return null;
  const u = await deps.prices.at(asset, ts);
  if (!u || seen.has(u.publishTime)) return null;
  seen.add(u.publishTime);
  if (u.publishTime < m.startTs || u.publishTime > m.endTs) return null;
  return crosses(m, u.price) ? u : null;
}
