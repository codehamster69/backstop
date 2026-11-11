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
    const amount = await allocatable(deps, vault, usdc);
    if (amount < MIN_ALLOCATION_USDC) {
      log.warn("vault reserve rules leave no room for this allocation", { market, wanted: usdc, allowed: amount });
      return sigs;
    }
    if (amount < usdc) log.info("allocation reduced to the vault's risk limits", { market, wanted: usdc, allowed: amount });
    if (vault.state === "open") sigs.push(await client.startEpoch());
    sigs.push(await client.allocate(pmMarket, amount));
  } catch (e) {
    if (/InsufficientVaultBalance|ReserveTooLow|AllocationTooLarge/i.test(msg(e))) {
      log.warn("vault cannot cover this allocation within its risk limits", { market, need: usdc, error: msg(e) });
      return sigs;
    }
    throw e;
  }
  return sigs;
}

const MIN_ALLOCATION_USDC = 1;

/**
 * Largest allocation (<= `wanted`) the program will accept (UP01): at most `max_allocation_bps` of the
 * vault value, and `reserve_bps` of it must stay liquid. Vault value is liquid USDC plus payouts
 * outstanding plus deployed cost, which is what the program snapshots at the epoch's first allocation.
 */
export async function allocatable(
  deps: KeeperDeps,
  vault: { tvlUsd: number; reserveUsd?: number },
  wanted: number,
): Promise<number> {
  const risk = await deps.client.fetchRisk();
  if (!risk) return wanted; // limits not set yet; the program rejects allocate until set_risk_params
  const value = vault.tvlUsd;
  const liquid = vault.reserveUsd ?? value;
  const maxOne = (value * risk.maxAllocationBps) / 10_000;
  const roomForReserve = liquid - (value * risk.reserveBps) / 10_000;
  // When a limit binds, round down to a cent and leave a cent of slack against rounding in the program.
  const limit = Math.min(maxOne, roomForReserve) - 0.01;
  return wanted <= limit ? wanted : Math.max(0, Math.floor(limit * 100 + 1e-6) / 100);
}

/**
 * True when `endTs` is the earliest unresolved expiry and no resolved market still holds an unsettled
 * allocation. Without it the epoch would never close, because the next day's allocations arrive first.
 */
export async function vaultTurn(deps: KeeperDeps, endTs: number, snapshot?: TouchMarketView[]): Promise<boolean> {
  const { client } = deps;
  const markets = snapshot ?? (await client.fetchTouchMarkets());
  const now = deps.now();
  // Only the 08:00Z grid counts: a short test market from someone's script must not hold the day's funding back.
  const onGrid = (x: TouchMarketView) => x.endTs % DAY === 8 * 3600;
  const earliest = Math.min(...markets.filter((x) => !x.resolved && onGrid(x) && deps.config.assets.includes(x.asset)).map((x) => x.endTs));
  if (endTs > earliest) return false;
  if (client.fetchAllocation) {
    for (const r of markets.filter((x) => x.resolved && now - x.endTs < 2 * DAY)) {
      const a = await client.fetchAllocation(pk(r.pmMarket));
      if (a && !a.settled) return false;
    }
  }
  return true;
}
