import type { JobResult, KeeperDeps } from "../types.js";
import { guarded, newResult, pk, short } from "../util.js";

/** Smallest slice worth a transaction. */
export const MIN_PAYOUT_USDC = 0.01;

/**
 * payout: for every touched, unresolved market, buy the YES of each holder that delegated to
 * `PayoutAuthority`, largest first, at 1 USDC each, until the vault reserve is empty.
 * Safe to re-run: a paid holder's YES has moved to the vault, so the next scan no longer sees it.
 * What the reserve cannot cover stays with the holder and pays at expiry.
 */
export async function payoutTouched(deps: KeeperDeps): Promise<JobResult> {
  const res = newResult("payoutTouched");
  const { client, config, log } = deps;
  const markets = (await client.fetchTouchMarkets()).filter((m) => m.touched && !m.resolved && config.assets.includes(m.asset));
  if (markets.length === 0) return res;

  let reserve: number;
  try {
    reserve = await client.reserveUsd();
  } catch (e) {
    // Vault not initialized on this cluster: nothing to pay from.
    log.warn("payout: vault reserve unavailable", { error: String(e) });
    return res;
  }

  for (const m of markets) {
    await guarded(deps, res, "payout", m.pmMarket, async () => {
      const holders = await client.fetchDelegatedHolders(pk(m.pmMarket));
      for (const h of holders) {
        if (reserve < MIN_PAYOUT_USDC) {
          res.skipped++;
          deps.state.health?.noteError?.(deps.now(), `payoutTouched: reserve empty, ${short(h.owner.toBase58())} pays at expiry`);
          continue;
        }
        const tokens = Math.floor(Math.min(h.tokens, reserve) * 1e6) / 1e6;
        if (config.dryRun) {
          log.info("dry run: would pay out", { market: m.pmMarket, holder: h.owner.toBase58(), tokens });
          res.skipped++;
          continue;
        }
        const sig = await client.payout(pk(m.pmMarket), tokens, h.owner);
        reserve -= tokens;
        res.done++;
        await deps.feed?.post({
          kind: "payout",
          asset: m.asset,
          barrier: m.barrier,
          usdc: tokens,
          seconds: m.touchTime !== undefined ? deps.now() - m.touchTime : undefined,
          signature: sig,
          market: m.address,
        });
        await deps.alerts?.paid(h.owner.toBase58(), {
          asset: m.asset,
          barrier: m.barrier,
          usdc: tokens,
          seconds: m.touchTime !== undefined ? deps.now() - m.touchTime : undefined,
          signature: sig,
        });
        log.info("paid out at the touch", { market: short(m.pmMarket), holder: short(h.owner.toBase58()), usdc: tokens, signature: sig });
      }
    });
  }
  return res;
}

/** collectPayout: after resolution, claim the 1 USDC per YES the vault bought at the touch. */
export async function collectPayouts(deps: KeeperDeps): Promise<JobResult> {
  const res = newResult("collectPayouts");
  const { client, log } = deps;
  let open;
  try {
    open = await client.fetchUncollectedPayouts();
  } catch (e) {
    log.warn("collect: could not read payout ledgers", { error: String(e) });
    return res;
  }
  if (open.length === 0) return res;
  const byPm = new Map((await client.fetchTouchMarkets()).map((m) => [m.pmMarket, m]));
  for (const pm of open) {
    const m = byPm.get(pm.toBase58());
    if (!m?.resolved) {
      res.skipped++;
      continue;
    }
    await guarded(deps, res, "collect", pm.toBase58(), async () => {
      if (deps.config.dryRun) {
        log.info("dry run: would collect payout", { market: pm.toBase58() });
        res.skipped++;
        return;
      }
      const sig = await client.collectPayout(pm);
      res.done++;
      log.info("collected payout", { market: short(pm.toBase58()), signature: sig });
    });
  }
  return res;
}
