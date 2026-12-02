import { barrierLadder, marketName, seedPriceBps, touchProbability } from "@backstop/core";
import type { Asset, Direction, JobResult, KeeperDeps, TouchMarketView } from "../types.js";
import { fundMarket } from "../liquidity.js";
import { listingTargets } from "../schedule.js";
import { realizedVol } from "../vol.js";
import { ASSET_TICK, guarded, newResult, pk, short } from "../util.js";
import { isDemoLine } from "./demoLine.js";

const DAY = 86_400;

/** Rungs of the ladder that have no market yet. Existing markets are matched to the nearest rung of their direction, so a drifted spot never produces duplicates. */
export function missingRungs(
  rungs: { direction: Direction; barrier: number }[],
  existing: TouchMarketView[],
): { direction: Direction; barrier: number }[] {
  const pool = { down: existing.filter((m) => m.direction === "down").map((m) => m.barrier), up: existing.filter((m) => m.direction === "up").map((m) => m.barrier) };
  const missing: { direction: Direction; barrier: number }[] = [];
  for (const r of rungs) {
    const list = pool[r.direction];
    if (list.length === 0) {
      missing.push(r);
      continue;
    }
    let best = 0;
    list.forEach((b, i) => {
      if (Math.abs(b - r.barrier) < Math.abs(list[best]! - r.barrier)) best = i;
    });
    list.splice(best, 1);
  }
  return missing;
}

/**
 * listMarkets: make sure the ladder for the next expiry exists for every asset, and that every
 * live market that has no liquidity yet gets seeded (this also repairs a create whose seeding failed).
 */
export async function listMarkets(deps: KeeperDeps): Promise<JobResult> {
  const { client, prices, history, config, log } = deps;
  const res = newResult("listMarkets");
  const now = deps.now();
  const createdNow = new Set<string>();
  const targets = config.assets.flatMap((asset) =>
    listingTargets(now, config, config.assetPctSteps[asset] ?? config.pctSteps).map((t) => ({ ...t, asset })),
  );
  targets.sort((a, b) => a.endTs - b.endTs);

  for (const { endTs, asset, pctSteps: steps } of targets) {
    const days = (endTs - now) / DAY;
    await guarded(deps, res, `ladder for ${asset}`, undefined, async () => {
      const all = await client.fetchTouchMarkets();
      const existing = all.filter((m) => m.asset === asset && m.endTs === endTs);
      const spot = (await prices.latest(asset)).price;
      const rungs = barrierLadder(spot, steps, ASSET_TICK[asset]);
      const missing = missingRungs(rungs, existing);
      if (missing.length === 0) {
        res.skipped++;
        log.info("ladder already complete", { asset, endTs, markets: existing.length });
      } else {
        const sigma = await volFor(deps, asset, now);
        for (const rung of missing) {
          const p = touchProbability(spot, rung.barrier, sigma, days);
          const initialPriceBps = seedPriceBps(p);
          // HW02: pools seeded this cheap fail pm-AMM's solvency guard after a few hours of decay
          // (every buy rejected with InsufficientVault), so do not list them. Move PCT_STEPS closer instead.
          if (initialPriceBps < config.minSeedPriceBps) {
            log.warn("rung too far from spot for its expiry, not listed", { asset, barrier: rung.barrier, endTs, initialPriceBps, min: config.minSeedPriceBps });
            res.skipped++;
            continue;
          }
          const name = marketName(asset, rung.direction, rung.barrier, endTs);
          if (config.dryRun) {
            log.info("dry run: would create market", { name, initialPriceBps, sigma });
            res.skipped++;
            continue;
          }
          await guarded(deps, res, `create ${name}`, undefined, async () => {
            // Re-check right before sending: another keeper run may have created this rung meanwhile.
            const fresh = (await client.fetchTouchMarkets()).filter((m) => m.asset === asset && m.endTs === endTs);
            const stillMissing = missingRungs(rungs, fresh);
            if (!stillMissing.some((r) => r.direction === rung.direction && r.barrier === rung.barrier)) {
              res.skipped++;
              return;
            }
            // The program wants a posted price at most 120 s old, so fetch it right before sending.
            const fresh2 = await prices.latest(asset);
            const { touchMarket, pmMarket } = await client.createTouchMarket({
              asset,
              direction: rung.direction,
              barrier: rung.barrier,
              endTs,
              initialPriceBps,
              priceUpdateBase64: fresh2.base64,
              priceAccount: fresh2.account,
            });
            res.done++;
            createdNow.add(pmMarket.toBase58());
            log.info("created market", { name, touchMarket: touchMarket.toBase58(), pmMarket: pmMarket.toBase58(), initialPriceBps });
            await guarded(deps, res, `seed ${name}`, pmMarket.toBase58(), async () => {
              const sigs = await fundMarket(deps, { pmMarket: pmMarket.toBase58(), asset, direction: rung.direction, barrier: rung.barrier, endTs });
              if (sigs.length) log.info("seeded market", { market: pmMarket.toBase58(), signatures: sigs });
            });
          });
        }
      }
    });
  }

  // Repair: live markets with no liquidity (create succeeded earlier, seeding did not).
  const everything = await client.fetchTouchMarkets();
  const live = everything.filter(
    (m) =>
      config.assets.includes(m.asset) &&
      !m.touched &&
      !m.resolved &&
      !createdNow.has(m.pmMarket) &&
      !isDemoLine(config, m) &&
      m.liquidityUsd === 0 &&
      m.endTs - now > config.minFundLeadSecs,
  );
  for (const m of live) {
    await guarded(deps, res, "seed unfunded market", m.pmMarket, async () => {
      const sigs = await fundMarket(deps, m, everything);
      if (sigs.length) {
        res.done++;
        log.info("seeded unfunded market", { market: short(m.pmMarket), signatures: sigs });
      } else res.skipped++;
    });
  }
  return res;
}

export async function volFor(deps: KeeperDeps, asset: Asset, now: number): Promise<number> {
  try {
    const candles = await deps.history.candles(asset, 60, now - 7 * DAY, now);
    return realizedVol(candles.map((c) => c.close));
  } catch (e) {
    deps.log.warn("could not fetch hourly history, using default volatility", { asset, error: String(e) });
    return realizedVol([]);
  }
}
