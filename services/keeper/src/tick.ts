import type { JobResult, KeeperDeps } from "./types.js";
import { listMarkets } from "./jobs/listMarkets.js";
import { watchTouches } from "./jobs/watchTouches.js";
import { catchUp } from "./jobs/catchUp.js";
import { resolveExpired } from "./jobs/resolveExpired.js";
import { settleAndSweep } from "./jobs/settleAndSweep.js";
import { msg } from "./util.js";

export const JOBS = [listMarkets, watchTouches, catchUp, resolveExpired, settleAndSweep] as const;

/** Runs every job once, in order. A job that throws is logged and does not stop the others. */
export async function tick(deps: KeeperDeps): Promise<JobResult[]> {
  const results: JobResult[] = [];
  for (const job of JOBS) {
    try {
      const r = await job(deps);
      results.push(r);
      deps.log.info(`${r.job}: done`, { done: r.done, skipped: r.skipped, failed: r.failed });
    } catch (e) {
      deps.log.error(`${job.name} crashed`, { error: msg(e) });
      results.push({ job: job.name, done: 0, skipped: 0, failed: 1 });
    }
  }
  return results;
}
