import type { JobResult, KeeperDeps } from "../types.js";
import { newResult } from "../util.js";

/**
 * snapshotStats (FN02): every 30 minutes, recount the hackathon-window numbers behind the site's /proof page.
 * The count runs in the background so it never holds up the other jobs; a failed count is logged and retried
 * after 5 minutes, and `/stats` keeps serving the last good report with its own "as of" time.
 */
export async function snapshotStats(deps: KeeperDeps): Promise<JobResult> {
  const res = newResult("snapshotStats");
  const s = deps.stats;
  if (!s) return res;
  if (s.due(deps.now())) {
    s.start();
    res.done++;
  } else res.skipped++;
  return res;
}
