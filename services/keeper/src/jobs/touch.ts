import type { JobResult, KeeperDeps, PriceUpdate, TouchMarketView } from "../types.js";
import { pk, short } from "../util.js";

/**
 * Posts `update` and records the touch, unless the market is already touched/resolved on chain
 * (so running twice, or two keepers at once, does not double-send). Returns true if a touch was sent.
 */
export async function recordIfNeeded(
  deps: KeeperDeps,
  res: JobResult,
  m: TouchMarketView,
  update: PriceUpdate,
  reason: string,
): Promise<boolean> {
  const addr = pk(m.address);
  const chain = await deps.client.fetchTouchMarket(addr);
  if (chain.touched || chain.resolved) {
    res.skipped++;
    return false;
  }
  if (deps.config.dryRun) {
    deps.log.info(`dry run: would record touch (${reason})`, { market: m.address, price: update.price, barrier: m.barrier });
    res.skipped++;
    return false;
  }
  const sigs = await deps.postTouch(addr, update.account ? [] : [update.base64], update.account);
  m.touched = true;
  deps.state.health?.noteTouch({ market: m.address, at: deps.now(), signature: sigs[sigs.length - 1], detail: `${m.direction} ${m.barrier} @ ${update.price}` });
  res.done++;
  deps.log.info(`recorded touch (${reason})`, {
    market: short(m.address),
    price: update.price,
    barrier: m.barrier,
    publishTime: update.publishTime,
    source: update.source,
    signatures: sigs,
  });
  return true;
}
