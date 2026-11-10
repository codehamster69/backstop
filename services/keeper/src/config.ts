import type { Asset, KeeperConfig } from "./types.js";

const ASSETS: Asset[] = ["SOL", "BTC", "ETH"];

function bool(v: string | undefined, dflt: boolean): boolean {
  if (v === undefined || v === "") return dflt;
  return ["1", "true", "yes"].includes(v.toLowerCase());
}

export function parseList(v: string | undefined, dflt: string): string[] {
  return (v === undefined || v === "" ? dflt : v)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Reads the keeper's tunables from env (names in `.env.example`). DRY_RUN defaults to true. */
export function loadConfig(env: Record<string, string | undefined>): KeeperConfig {
  const assets = parseList(env.ASSETS, "SOL").map((a) => {
    const up = a.toUpperCase() as Asset;
    if (!ASSETS.includes(up)) throw new Error(`ASSETS: unknown asset "${a}" (expected ${ASSETS.join(", ")})`);
    return up;
  });
  const pctSteps = parseList(env.PCT_STEPS, "0.05,0.10,0.15").map(Number);
  if (pctSteps.some((s) => !(s > 0 && s < 1))) throw new Error("PCT_STEPS: every step must be in (0, 1)");
  const schedule = (env.EXPIRY_SCHEDULE || "daily").toLowerCase();
  if (schedule !== "daily" && schedule !== "weekly") throw new Error('EXPIRY_SCHEDULE must be "daily" or "weekly"');
  const liquidityPerMarketUsdc = Number(env.LIQUIDITY_PER_MARKET_USDC || "50");
  if (!(liquidityPerMarketUsdc > 0)) throw new Error("LIQUIDITY_PER_MARKET_USDC must be positive");
  const source = (env.LIQUIDITY_SOURCE || "wallet").toLowerCase();
  if (source !== "wallet" && source !== "vault") throw new Error('LIQUIDITY_SOURCE must be "wallet" or "vault"');
  return {
    assets,
    pctSteps,
    expirySchedule: schedule,
    liquidityPerMarketUsdc,
    liquiditySource: source,
    dryRun: bool(env.DRY_RUN, true),
    minLeadSecs: 6 * 3600,
    minFundLeadSecs: 15 * 60,
  };
}
