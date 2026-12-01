import type { JobResult, KeeperDeps } from "../types.js";
import { guarded, newResult, pk, short } from "../util.js";

export const SWEEP_MIN_USDC = 1;
/** Without `fetchAllocation`, only try settling markets resolved this recently. */
// HW02: was 7 days. The keeper was down Nov 16 to Dec 1, and six Nov 14 allocations fell out of the
// window unsettled, which held $520 of vault value and left no room to fund new markets. Look back
// further and remember settled markets in memory so the extra range costs one read per market per process.
export const SETTLE_LOOKBACK_SECS = 45 * 86_400;

/** settleAndSweep: settle resolved vault allocations, end the epoch when possible, sweep creator fees above 1 USDC. */
export async function settleAndSweep(deps: KeeperDeps): Promise<JobResult> {
  const res = newResult("settleAndSweep");
  const { client, config, log } = deps;
  const now = deps.now();

  if (config.liquiditySource === "vault") {
    const markets = await client.fetchTouchMarkets();
    const done = (deps.state.settled ??= new Set<string>());
    const resolved = markets.filter((m) => m.resolved && now - m.endTs < SETTLE_LOOKBACK_SECS && !done.has(m.pmMarket));
    for (const m of resolved) {
      await guarded(deps, res, "settle", m.pmMarket, async () => {
        if (client.fetchAllocation) {
          const a = await client.fetchAllocation(pk(m.pmMarket));
          if (!a || a.settled) {
            done.add(m.pmMarket);
            res.skipped++;
            return;
          }
        }
        if (config.dryRun) {
          log.info("dry run: would settle", { market: m.pmMarket });
          res.skipped++;
          return;
        }
        const sig = await client.settle(pk(m.pmMarket));
        res.done++;
        log.info("settled allocation", { market: short(m.pmMarket), signature: sig });
      });
    }
  }

  // Sweep before ending the epoch: since WP11, fees only reach the vault while it is Live.
  await guarded(deps, res, "sweep fees", undefined, async () => {
    const balance = await client.feeBalanceUsd();
    if (balance <= SWEEP_MIN_USDC) {
      res.skipped++;
      return;
    }
    if (config.dryRun) {
      log.info("dry run: would sweep fees", { balanceUsd: balance });
      res.skipped++;
      return;
    }
    const sig = await client.sweepFees();
    res.done++;
    log.info("swept fees", { balanceUsd: balance, signature: sig });
  });

  if (config.liquiditySource === "vault") {
    const markets = await client.fetchTouchMarkets();
    await guarded(deps, res, "end epoch", undefined, async () => {
      const vault = await client.fetchVault();
      // Exact when the chain count is known; otherwise any unresolved market blocks the close.
      const stillLive =
        vault.activeAllocations !== undefined
          ? vault.activeAllocations > 0
          : markets.some((m) => !m.resolved && m.endTs > now - SETTLE_LOOKBACK_SECS);
      if (vault.state !== "live" || stillLive) {
        res.skipped++;
        return;
      }
      if (config.dryRun) {
        log.info("dry run: would end epoch", { epoch: vault.epoch });
        res.skipped++;
        return;
      }
      const sig = await client.endEpoch();
      res.done++;
      log.info("ended epoch", { epoch: vault.epoch, signature: sig });
    });
  }
  return res;
}
