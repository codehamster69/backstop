import { marketName, seedPriceBps, touchProbability } from "@backstop/core";
import type { JobResult, KeeperConfig, KeeperDeps, TouchMarketView } from "../types.js";
import { volFor } from "./listMarkets.js";
import { guarded, newResult } from "../util.js";

const DAY = 86_400;
const EXPIRY_HOUR_SECS = 8 * 3600;
/** A new demo line is created when none has this long left, so a visitor always has time to buy and watch. */
const MIN_LEFT_SECS = 40 * 60;

/** A demo line is a SOL market that ends off the 08:00Z grid, within a few hours. Only meaningful when the feature is on. */
export function isDemoLine(config: Pick<KeeperConfig, "demoLineMinutes">, m: Pick<TouchMarketView, "asset" | "endTs">): boolean {
  return config.demoLineMinutes > 0 && m.asset === "SOL" && m.endTs % DAY !== EXPIRY_HOUR_SECS;
}

/** Asks the pm-AMM devnet faucet for mUSDC, at most once an hour. Never throws: a refused request is logged and the keeper carries on. */
export async function refillFromFaucet(deps: KeeperDeps): Promise<void> {
  const { config, log, state } = deps;
  if (!config.musdcFaucetUrl || !deps.walletAddress) return;
  const now = deps.now();
  if (state.lastFaucetAt !== undefined && now - state.lastFaucetAt < 3600) return;
  state.lastFaucetAt = now;
  try {
    const res = await fetch(config.musdcFaucetUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ wallet: deps.walletAddress }),
    });
    log.info("mUSDC faucet requested", { status: res.status });
  } catch (e) {
    log.warn("mUSDC faucet request failed", { error: String(e) });
  }
}

/**
 * demoLine: keep one short SOL "down" market just beyond spot (DEMO_LINE_PCT), ending DEMO_LINE_MINUTES ahead,
 * so a visitor can buy a cover and watch a real touch and payout in one sitting. Seeded from the keeper wallet.
 */
export async function demoLine(deps: KeeperDeps): Promise<JobResult> {
  const { client, prices, config, log } = deps;
  const res = newResult("demoLine");
  if (config.demoLineMinutes <= 0) return res;
  const now = deps.now();
  await guarded(deps, res, "demo line", undefined, async () => {
    const all = (await client.fetchTouchMarkets()).filter((m) => isDemoLine(config, m));
    const live = all.filter((m) => !m.touched && !m.resolved && m.endTs - now >= MIN_LEFT_SECS);
    if (live.length > 0) {
      res.skipped++;
      return;
    }
    // Rent is not recoverable, and a 0.3% line touches within minutes: cap how often a new one is opened.
    if (config.demoLineCooldownMinutes > 0 && all.some((m) => now - m.startTs < config.demoLineCooldownMinutes * 60)) {
      res.skipped++;
      return;
    }
    // Round the expiry up to a 15 minute mark so markets line up and names stay readable.
    const endTs = Math.ceil((now + config.demoLineMinutes * 60) / 900) * 900;
    const spot = (await prices.latest("SOL")).price;
    // Cent precision: the ladder tick (0.5) is too coarse for a line this close to spot.
    const barrier = Math.floor(spot * (1 - config.demoLinePct) * 100) / 100;
    const name = marketName("SOL", "down", barrier, endTs);
    const sigma = await volFor(deps, "SOL", now);
    const initialPriceBps = seedPriceBps(touchProbability(spot, barrier, sigma, (endTs - now) / DAY));
    if (config.dryRun) {
      log.info("dry run: would create demo line", { name, initialPriceBps });
      res.skipped++;
      return;
    }
    const fresh = await prices.latest("SOL"); // the program wants a posted price at most 120 s old
    const { touchMarket, pmMarket } = await client.createTouchMarket({
      asset: "SOL",
      direction: "down",
      barrier,
      endTs,
      initialPriceBps,
      priceUpdateBase64: fresh.base64,
      priceAccount: fresh.account,
    });
    res.done++;
    log.info("created demo line", { name, touchMarket: touchMarket.toBase58(), pmMarket: pmMarket.toBase58(), initialPriceBps });
    let have = await client.walletUsdcBalance();
    if (have < config.demoLineUsdc) {
      await refillFromFaucet(deps);
      have = await client.walletUsdcBalance();
    }
    if (have < config.demoLineUsdc) {
      log.warn("keeper wallet has too little USDC to seed the demo line", { have, need: config.demoLineUsdc });
      return;
    }
    const sig = await client.depositLiquidity(pmMarket, config.demoLineUsdc);
    log.info("seeded demo line", { market: pmMarket.toBase58(), signature: sig });
  });
  return res;
}
