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
  const assetPctSteps: KeeperConfig["assetPctSteps"] = {};
  for (const a of ASSETS) {
    const v = env[`PCT_STEPS_${a}`];
    if (v) {
      const steps = parseList(v, "").map(Number);
      if (steps.some((s) => !(s > 0 && s < 1))) throw new Error(`PCT_STEPS_${a}: every step must be in (0, 1)`);
      assetPctSteps[a] = steps;
    }
  }
  const weeklyPctSteps = parseList(env.WEEKLY_PCT_STEPS, "").map(Number);
  if (weeklyPctSteps.some((s) => !(s > 0 && s < 1))) throw new Error("WEEKLY_PCT_STEPS: every step must be in (0, 1)");
  const dailyAhead = Number(env.DAILY_AHEAD || "1");
  if (!Number.isInteger(dailyAhead) || dailyAhead < 1 || dailyAhead > 7) throw new Error("DAILY_AHEAD must be an integer from 1 to 7");
  const schedule = (env.EXPIRY_SCHEDULE || "daily").toLowerCase();
  if (schedule !== "daily" && schedule !== "weekly") throw new Error('EXPIRY_SCHEDULE must be "daily" or "weekly"');
  const liquidityPerMarketUsdc = Number(env.LIQUIDITY_PER_MARKET_USDC || "50");
  if (!(liquidityPerMarketUsdc > 0)) throw new Error("LIQUIDITY_PER_MARKET_USDC must be positive");
  const source = (env.LIQUIDITY_SOURCE || "wallet").toLowerCase();
  if (source !== "wallet" && source !== "vault") throw new Error('LIQUIDITY_SOURCE must be "wallet" or "vault"');
  const liquidityByPct: Record<number, number> = {};
  for (const pair of parseList(env.LIQUIDITY_BY_PCT, "")) {
    const [pct, usdc] = pair.split(":").map(Number);
    if (!(pct! > 0 && pct! < 1) || !(usdc! > 0)) throw new Error(`LIQUIDITY_BY_PCT: bad entry "${pair}" (expected 0.10:25)`);
    liquidityByPct[pct!] = usdc!;
  }
  const weeklySource = (env.WEEKLY_LIQUIDITY_SOURCE || "wallet").toLowerCase();
  if (weeklySource !== "wallet" && weeklySource !== "vault") throw new Error('WEEKLY_LIQUIDITY_SOURCE must be "wallet" or "vault"');
  const demoLineMinutes = Number(env.DEMO_LINE_MINUTES || "0");
  if (!(demoLineMinutes === 0 || (demoLineMinutes >= 15 && demoLineMinutes <= 360))) throw new Error("DEMO_LINE_MINUTES must be 0 (off) or 15 to 360");
  const demoLinePct = Number(env.DEMO_LINE_PCT || "0.003");
  if (!(demoLinePct > 0 && demoLinePct < 0.05)) throw new Error("DEMO_LINE_PCT must be in (0, 0.05)");
  const demoLineCooldownMinutes = Number(env.DEMO_LINE_COOLDOWN_MINUTES || "0");
  if (!(demoLineCooldownMinutes >= 0 && demoLineCooldownMinutes <= 1440)) throw new Error("DEMO_LINE_COOLDOWN_MINUTES must be 0 to 1440");
  const demoLineUsdc = Number(env.DEMO_LINE_USDC || "20");
  if (!(demoLineUsdc > 0)) throw new Error("DEMO_LINE_USDC must be positive");
  const minSeedPriceBps = Number(env.MIN_SEED_PRICE_BPS || "500");
  if (!(minSeedPriceBps >= 0 && minSeedPriceBps <= 5000)) throw new Error("MIN_SEED_PRICE_BPS must be 0 to 5000");
  return {
    minSeedPriceBps,
    demoLineMinutes,
    demoLineCooldownMinutes,
    demoLinePct,
    demoLineUsdc,
    musdcFaucetUrl: env.MUSDC_FAUCET_URL || "",
    assets,
    liquidityByPct,
    weeklyLiquiditySource: weeklySource,
    pctSteps,
    assetPctSteps,
    dailyAhead,
    weeklyPctSteps,
    expirySchedule: schedule,
    liquidityPerMarketUsdc,
    liquiditySource: source,
    dryRun: bool(env.DRY_RUN, true),
    minLeadSecs: 6 * 3600,
    minFundLeadSecs: 15 * 60,
  };
}
