import { renewalCandidates, type PlanView } from "@backstop/sdk";
import type { JobResult, KeeperDeps, TouchMarketView } from "../types.js";
import { guarded, newResult, pk, short } from "../util.js";
import { MIN_PAYOUT_USDC } from "./payout.js";

/** Lines tried per plan per tick, closest first. */
const MAX_TRIES = 3;

/**
 * renewPlans (HW04): right after the daily markets are listed, buy each active "Keep me covered"
 * plan its cover on the next daily market. One fresh Pyth update per asset is posted with each
 * renewal; the program checks every limit, so a skipped or failed plan simply waits for the next
 * tick. Safe to re-run: a renewed plan's `lastEndTs` equals the next expiry, so it is skipped.
 */
export async function renewPlans(deps: KeeperDeps): Promise<JobResult> {
  const res = newResult("renewPlans");
  const { client, config, log } = deps;
  if (!client.fetchPlans || !client.renewPlan) return res;
  const plans = (await client.fetchPlans()).filter((p) => p.active && config.assets.includes(p.asset));
  if (plans.length === 0) return res;
  const markets = await client.fetchTouchMarkets();
  const now = deps.now();

  const byAsset = new Map<string, PlanView[]>();
  for (const p of plans) byAsset.set(p.asset, [...(byAsset.get(p.asset) ?? []), p]);
  for (const [asset, list] of byAsset) {
    // Already renewed for the next expiry (lastEndTs in the future) or past its end: nothing to do.
    const due = list.filter((p) => p.lastEndTs <= now && p.endTs > now);
    res.skipped += list.length - due.length;
    if (due.length === 0) continue;
    let price;
    try {
      price = await deps.prices.latest(asset as never);
    } catch (e) {
      log.warn("renew: no price", { asset, error: String(e) });
      res.skipped += due.length;
      continue;
    }
    for (const p of due) {
      // Closest line first; a line too shallow for the plan's price cap falls through to the next one.
      const cands = renewalCandidates(p, markets, price.price, now).slice(0, MAX_TRIES);
      if (!cands.length) {
        res.skipped++;
        continue;
      }
      await guarded(deps, res, "renew", cands[0]!.pmMarket, async () => {
        if (config.dryRun) {
          log.info("dry run: would renew plan", { plan: short(p.address), market: short(cands[0]!.pmMarket) });
          res.skipped++;
          return;
        }
        for (const m of cands) {
          // A fresh update per renewal: the program wants it <= 120 s old.
          const upd = await deps.prices.latest(asset as never);
          const r = await client.renewPlan!(p, m, upd.base64, upd.account);
          if (!r) {
            log.warn("renew: cannot size within the plan's caps", { plan: short(p.address), market: short(m.pmMarket) });
            continue;
          }
          res.done++;
          log.info("renewed cover plan", { plan: short(p.address), owner: short(p.owner), market: short(m.pmMarket), premium: r.premiumUsd, signatures: r.signatures });
          return;
        }
        res.skipped++;
      });
    }
  }
  return res;
}

/**
 * payoutPlans (HW04): pay the YES that plans hold in touched, unresolved markets to their owners,
 * like `payoutTouched` does for delegated wallets, until the vault reserve runs out.
 */
export async function payoutPlans(deps: KeeperDeps): Promise<JobResult> {
  const res = newResult("payoutPlans");
  const { client, config, log } = deps;
  if (!client.fetchPlans || !client.fetchPlanHoldings || !client.payoutPlan) return res;
  const touched = (await client.fetchTouchMarkets()).filter((m) => m.touched && !m.resolved && config.assets.includes(m.asset));
  if (touched.length === 0) return res;
  const plans = await client.fetchPlans();
  if (plans.length === 0) return res;
  let reserve: number;
  try {
    reserve = await client.reserveUsd();
  } catch (e) {
    log.warn("payoutPlans: vault reserve unavailable", { error: String(e) });
    return res;
  }
  for (const p of plans) {
    const mine: TouchMarketView[] = touched.filter((m) => m.asset === p.asset && m.direction === p.direction);
    if (mine.length === 0) continue;
    await guarded(deps, res, "payoutPlan", p.address, async () => {
      for (const h of await client.fetchPlanHoldings!(p, mine)) {
        if (reserve < MIN_PAYOUT_USDC) {
          res.skipped++;
          continue;
        }
        const tokens = Math.min(h.tokens, Math.floor(reserve * 1e6) / 1e6);
        if (config.dryRun) {
          log.info("dry run: would pay plan", { plan: short(p.address), market: short(h.market.pmMarket), tokens });
          res.skipped++;
          continue;
        }
        const sig = await client.payoutPlan!(p, pk(h.market.pmMarket), tokens);
        reserve -= tokens;
        res.done++;
        log.info("paid plan cover at the touch", { plan: short(p.address), owner: short(p.owner), usdc: tokens, signature: sig });
      }
    });
  }
  return res;
}
