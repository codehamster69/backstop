#!/usr/bin/env node
import { buildDeps } from "./runtime.js";
import { tick } from "./tick.js";

const LOOP_MS = 20_000;

async function main() {
  const cmd = process.argv[2];
  if (cmd !== "tick" && cmd !== "run") {
    console.error("usage: keeper <tick|run>\n  tick  run every job once (for cron)\n  run   loop every 20 seconds");
    process.exit(2);
  }
  const deps = buildDeps();
  deps.log.info("keeper starting", {
    cmd,
    dryRun: deps.config.dryRun,
    assets: deps.config.assets,
    schedule: deps.config.expirySchedule,
    liquiditySource: deps.config.liquiditySource,
  });
  if (cmd === "tick") {
    const results = await tick(deps);
    process.exit(results.some((r) => r.failed > 0) ? 1 : 0);
  }
  let stop = false;
  for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, () => (stop = true));
  while (!stop) {
    const started = Date.now();
    await tick(deps);
    const wait = Math.max(0, LOOP_MS - (Date.now() - started));
    await new Promise((r) => setTimeout(r, wait));
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
