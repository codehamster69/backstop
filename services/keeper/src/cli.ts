#!/usr/bin/env node
import { buildDeps } from "./runtime.js";
import { tick } from "./tick.js";
import { HealthTracker, LOW_SOL, startHealthServer } from "./health.js";
import { statsFromEnv } from "./stats.js";
import { DEFAULT_UPTIME_SINCE, UptimeLog } from "./uptime.js";

const LOOP_MS = 20_000;
/** Forget the incremental scan points every 10 minutes so the Pyth history is re-read from each market's start. */
const RESCAN_EVERY_TICKS = 30;
/** Check the wallet balance about every 5 minutes. */
const BALANCE_EVERY_TICKS = 15;

async function main() {
  const cmd = process.argv[2];
  if (cmd !== "tick" && cmd !== "run") {
    console.error("usage: keeper <tick|run>\n  tick  run every job once (for cron)\n  run   loop every 20 seconds, serve GET /health on $PORT");
    process.exit(2);
  }
  const deps = buildDeps();
  deps.log.info("keeper starting", {
    cmd,
    dryRun: deps.config.dryRun,
    assets: deps.config.assets,
    schedule: deps.config.expirySchedule,
    dailyAhead: deps.config.dailyAhead,
    weeklyPctSteps: deps.config.weeklyPctSteps,
    liquiditySource: deps.config.liquiditySource,
  });
  if (cmd === "tick") {
    const results = await tick(deps);
    process.exit(results.some((r) => r.failed > 0) ? 1 : 0);
  }
  const uptimeFile = process.env.UPTIME_FILE || undefined;
  const uptime = new UptimeLog(Number(process.env.UPTIME_SINCE || DEFAULT_UPTIME_SINCE), uptimeFile);
  const tracker = new HealthTracker(deps.now(), uptime, !!uptimeFile);
  deps.state.health = tracker;
  deps.stats = statsFromEnv(process.env, { prices: deps.prices, assets: deps.config.assets, walletAddress: deps.walletAddress, now: deps.now, log: deps.log });
  const port = Number(process.env.PORT || process.env.HEALTH_PORT || 0);
  if (port) {
    startHealthServer(port, {
      tracker,
      client: deps.client,
      walletAddress: deps.walletAddress ?? "",
      version: process.env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 7) || process.env.KEEPER_VERSION || "dev",
      dryRun: deps.config.dryRun,
      now: deps.now,
      log: deps.log,
      sources: deps.sources,
      alerts: deps.alerts,
      stats: deps.stats,
    });
    deps.log.info("health endpoint listening", { port });
  }
  let stop = false;
  for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => (stop = true));
  let n = 0;
  while (!stop) {
    const started = Date.now();
    if (n > 0 && n % RESCAN_EVERY_TICKS === 0) deps.state.scanned.clear();
    await tick(deps);
    if (n % BALANCE_EVERY_TICKS === 0) {
      const sol = await deps.client.walletSolBalance().catch(() => null);
      if (sol !== null) uptime.recordSol(deps.now(), sol);
      if (sol !== null && sol < LOW_SOL) deps.log.error("ALERT", { alerts: [`keeper wallet low on SOL (${sol.toFixed(3)} < ${LOW_SOL})`] });
    }
    n++;
    const wait = Math.max(0, LOOP_MS - (Date.now() - started));
    await new Promise((r) => setTimeout(r, wait));
  }
  process.exit(0);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
