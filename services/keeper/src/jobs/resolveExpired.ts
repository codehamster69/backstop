import type { JobResult, KeeperDeps } from "../types.js";
import { guarded, newResult, pk, short } from "../util.js";

/** resolveExpired: resolve every market that `resolve()` would accept (SPEC 4.1 item 5). */
export async function resolveExpired(deps: KeeperDeps): Promise<JobResult> {
  const res = newResult("resolveExpired");
  const now = deps.now();
  const { graceSecs } = await deps.client.fetchConfig();
  const due = (await deps.client.fetchTouchMarkets()).filter(
    (m) => !m.resolved && now >= m.endTs && (m.touched || now >= m.endTs + graceSecs),
  );
  for (const m of due) {
    await guarded(deps, res, "resolve", m.address, async () => {
      const chain = await deps.client.fetchTouchMarket(pk(m.address));
      if (chain.resolved) {
        res.skipped++;
        return;
      }
      if (deps.config.dryRun) {
        deps.log.info("dry run: would resolve", { market: m.address, touched: chain.touched });
        res.skipped++;
        return;
      }
      const sig = await deps.client.resolve(pk(m.address));
      res.done++;
      deps.state.health?.noteResolution({ market: m.address, at: deps.now(), signature: sig, detail: chain.touched ? "YES" : "NO" });
      deps.log.info("resolved", { market: short(m.address), outcome: chain.touched ? "YES" : "NO", signature: sig });
    });
  }
  return res;
}
