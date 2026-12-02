import type { JobResult, KeeperDeps } from "../types.js";
import { guarded, newResult, pk, short } from "../util.js";
import { isDemoLine } from "./demoLine.js";

/** Check each line about every 10 minutes (the loop ticks every 20 s). */
export const BUYABLE_EVERY_SECS = 600;
/** USDC added to a pool per attempt, and attempts per market per run. */
export const TOP_UP_USDC = 0.5;
export const MAX_TOP_UPS = 4;
/** Keep this much in the keeper wallet for demo lines and fees. */
const WALLET_FLOOR_USDC = 5;

/**
 * keepBuyable (HW02): every live, funded line must accept a cover buy. pm-AMM's swap has a solvency
 * guard (vault >= max over YES/NO of supply + reserve + unclaimed excess). On lines seeded at a low
 * YES price, its time-decay accrual can leave the pool a few tenths of a USDC short, and then every
 * buy fails with InsufficientVault (seen on the Dec 3 2026 lines: short $0.21 to $0.40 at 2 to 4%).
 * The job simulates a small buy on each line and, when the guard rejects it, adds USDC from the
 * keeper wallet straight into the pool's vault until a buy passes. Simulations send nothing.
 */
export async function keepBuyable(deps: KeeperDeps): Promise<JobResult> {
  const res = newResult("keepBuyable");
  const { client, config, log } = deps;
  if (!client.buyCheck || !client.topUpPool) return res;
  const now = deps.now();
  const last = deps.state.lastBuyableCheck ?? 0;
  if (now - last < BUYABLE_EVERY_SECS) return res;
  deps.state.lastBuyableCheck = now;

  const live = (await client.fetchTouchMarkets()).filter(
    (m) =>
      config.assets.includes(m.asset) &&
      !m.touched &&
      !m.resolved &&
      m.liquidityUsd > 0 &&
      !isDemoLine(config, m) &&
      m.endTs - now > config.minFundLeadSecs,
  );
  for (const m of live) {
    await guarded(deps, res, "buy check", m.pmMarket, async () => {
      let state = await client.buyCheck!(pk(m.pmMarket));
      if (state !== "insolvent") {
        res.skipped++;
        return;
      }
      if (config.dryRun) {
        log.info("dry run: line rejects buys (InsufficientVault), would top up the pool", { market: m.pmMarket });
        res.skipped++;
        return;
      }
      const sigs: string[] = [];
      for (let i = 0; i < MAX_TOP_UPS && state === "insolvent"; i++) {
        if ((await client.walletUsdcBalance()) < WALLET_FLOOR_USDC + TOP_UP_USDC) {
          log.warn("line rejects buys and the keeper wallet is too low to top up its pool", { market: m.pmMarket });
          break;
        }
        sigs.push(await client.topUpPool!(pk(m.pmMarket), TOP_UP_USDC));
        state = await client.buyCheck!(pk(m.pmMarket));
      }
      if (state === "insolvent") throw new Error(`still rejects buys after ${sigs.length} top-ups of ${TOP_UP_USDC} USDC`);
      res.done++;
      log.info("topped up pool so the line accepts buys", { market: short(m.pmMarket), usdc: sigs.length * TOP_UP_USDC, signatures: sigs });
    });
  }
  return res;
}
