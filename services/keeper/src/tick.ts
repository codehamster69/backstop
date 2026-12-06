import type { JobResult, KeeperDeps } from "./types.js";
import { keepBuyable } from "./jobs/keepBuyable.js";
import { listMarkets } from "./jobs/listMarkets.js";
import { demoLine } from "./jobs/demoLine.js";
import { watchTouches } from "./jobs/watchTouches.js";
import { catchUp } from "./jobs/catchUp.js";
import { resolveExpired } from "./jobs/resolveExpired.js";
import { settleAndSweep } from "./jobs/settleAndSweep.js";
import { collectPayouts, payoutTouched } from "./jobs/payout.js";
import { publishFeed } from "./jobs/publishFeed.js";
import { snapshotStats } from "./jobs/snapshotStats.js";
import { sendAlerts } from "./jobs/alerts.js";
import { payoutPlans, renewPlans } from "./jobs/renew.js";
import { MAX_FAILED_TICKS } from "./health.js";
import { msg } from "./util.js";

export const JOBS = [listMarkets, renewPlans, keepBuyable, demoLine, watchTouches, catchUp, payoutTouched, payoutPlans, resolveExpired, collectPayouts, settleAndSweep, publishFeed, sendAlerts, snapshotStats] as const;

/** Runs every job once, in order. A job that throws is logged and does not stop the others. */
export async function tick(deps: KeeperDeps): Promise<JobResult[]> {
  const results: JobResult[] = [];
  const started = Date.now();
  for (const job of JOBS) {
    try {
      const r = await job(deps);
      results.push(r);
      deps.log.info(`${r.job}: done`, { done: r.done, skipped: r.skipped, failed: r.failed });
    } catch (e) {
      deps.log.error(`${job.name} crashed`, { error: msg(e) });
      deps.state.health?.noteError(deps.now(), `${job.name}: ${msg(e)}`);
      results.push({ job: job.name, done: 0, skipped: 0, failed: 1 });
    }
  }
  const h = deps.state.health;
  if (h) {
    h.recordTick(results, deps.now(), Date.now() - started);
    const bad = h.alerts(deps.now(), null);
    // Log once when a streak crosses the threshold, then every 10th tick so it stays visible without flooding.
    if (bad.length && (h.failedTicksInARow === MAX_FAILED_TICKS || (h.failedTicksInARow > MAX_FAILED_TICKS && h.failedTicksInARow % 10 === 0)))
      deps.log.error("ALERT", { alerts: bad });
  }
  return results;
}
