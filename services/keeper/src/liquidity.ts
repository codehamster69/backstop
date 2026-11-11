import type { KeeperConfig, KeeperDeps, LiquiditySourceKind, TouchMarketView } from "./types.js";
import { msg, pk } from "./util.js";

const DAY = 86_400;

export type FundTarget = Pick<TouchMarketView, "pmMarket" | "asset" | "direction" | "barrier" | "endTs">;

const nearest = (x: number, list: number[]) => list.reduce((best, v) => (Math.abs(v - x) < Math.abs(best - x) ? v : best), list[0]!);

/** Distance of the barrier from spot, as a fraction. */
export const pctFromSpot = (m: Pick<TouchMarketView, "barrier">, spot: number) => Math.abs(m.barrier / spot - 1);

/** USDC to seed: the entry for the nearest configured distance, else the flat default. */
export function liquidityFor(config: KeeperConfig, pct: number): number {
  const keys = Object.keys(config.liquidityByPct).map(Number);
  return keys.length ? config.liquidityByPct[nearest(pct, keys)]! : config.liquidityPerMarketUsdc;
}

/**
 * Weekly-set line: a Friday expiry whose distance is closer to a weekly step than to any main step.
 * On a tie the main product wins.
 */
export function isWeeklyLine(config: KeeperConfig, m: Pick<TouchMarketView, "endTs" | "asset">, pct: number): boolean {
  if (!config.weeklyPctSteps.length) return false;
  if ((Math.floor(m.endTs / DAY) + 4) % 7 !== 5) return false;
  const main = config.assetPctSteps[m.asset] ?? config.pctSteps;
  const d = (list: number[]) => Math.abs(nearest(pct, list) - pct);
  return config.expirySchedule === "weekly" ? false : d(config.weeklyPctSteps) < d(main) - 1e-9;
}

export function sourceFor(config: KeeperConfig, m: Pick<TouchMarketView, "endTs" | "asset">, pct: number): LiquiditySourceKind {
  return isWeeklyLine(config, m, pct) ? config.weeklyLiquiditySource : config.liquiditySource;
}

/**
 * Seeds one market. Wallet source: deposit from the keeper wallet into pm-AMM. Vault source:
 * `startEpoch` if the vault is Open, then `allocate`. Vault funding is just-in-time: only the earliest
 * unresolved expiry is funded, and only once every earlier allocation has settled, so the epoch can
 * close (settle, sweep, end) between days. Returns signatures, or [] when nothing was sent.
 */
export async function fundMarket(deps: KeeperDeps, m: FundTarget, snapshot?: TouchMarketView[]): Promise<string[]> {
  const { client, config, log } = deps;
  const pmMarket = pk(m.pmMarket);
  const spot = (await deps.prices.latest(m.asset)).price;
  const pct = pctFromSpot(m, spot);
  const usdc = liquidityFor(config, pct);
  const source = sourceFor(config, m, pct);
  const market = m.pmMarket;
  if (config.dryRun) {
    log.info(`dry run: would fund market from ${source}`, { market, usdc });
    return [];
  }
  if (source === "wallet") {
    const have = await client.walletUsdcBalance();
    if (have < usdc) {
      log.warn("keeper wallet has too little USDC to seed liquidity", { market, have, need: usdc });
      return [];
    }
    return [await client.depositLiquidity(pmMarket, usdc)];
  }
  if (!(await vaultTurn(deps, m.endTs, snapshot))) {
    log.info("vault funding waits for the previous day to settle", { market, endTs: m.endTs });
    return [];
  }
  const sigs: string[] = [];
  try {
    const vault = await client.fetchVault();
    if (vault.state === "open") sigs.push(await client.startEpoch());
    sigs.push(await client.allocate(pmMarket, usdc));
  } catch (e) {
    if (/InsufficientVaultBalance/i.test(msg(e))) {
      log.warn("vault has too little idle USDC for this allocation", { market, need: usdc });
      return sigs;
    }
    throw e;
  }
  return sigs;
}

/**
 * True when `endTs` is the earliest unresolved expiry and no resolved market still holds an unsettled
 * allocation. Without it the epoch would never close, because the next day's allocations arrive first.
 */
export async function vaultTurn(deps: KeeperDeps, endTs: number, snapshot?: TouchMarketView[]): Promise<boolean> {
  const { client } = deps;
  const markets = snapshot ?? (await client.fetchTouchMarkets());
  const now = deps.now();
  const earliest = Math.min(...markets.filter((x) => !x.resolved && deps.config.assets.includes(x.asset)).map((x) => x.endTs));
  if (endTs > earliest) return false;
  if (client.fetchAllocation) {
    for (const r of markets.filter((x) => x.resolved && now - x.endTs < 2 * DAY)) {
      const a = await client.fetchAllocation(pk(r.pmMarket));
      if (a && !a.settled) return false;
    }
  }
  return true;
}
