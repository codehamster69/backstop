// One-off keeper maintenance on devnet: records touches, resolves expired markets, settles and sweeps. No market listing (seed-demo-devnet.ts does that).
// There is no always-on keeper host, so run this now and then (daily is enough) while the demo is live.
//   pnpm --filter @backstop/scripts exec tsx keeper-maintain-devnet.ts
import fs from "node:fs";
import { buildDeps } from "../services/keeper/src/runtime.js";
import { watchTouches } from "../services/keeper/src/jobs/watchTouches.js";
import { catchUp } from "../services/keeper/src/jobs/catchUp.js";
import { resolveExpired } from "../services/keeper/src/jobs/resolveExpired.js";
import { settleAndSweep } from "../services/keeper/src/jobs/settleAndSweep.js";
import { KEYS_DIR } from "./lib/common.js";

const deps = buildDeps({
  ASSETS: "SOL,BTC,ETH",
  EXPIRY_SCHEDULE: "weekly",
  LIQUIDITY_SOURCE: "wallet",
  DRY_RUN: "false",
  NEXT_PUBLIC_CLUSTER: "devnet",
  KEEPER_KEYPAIR: fs.readFileSync(`${KEYS_DIR}/keeper-devnet.json`, "utf8"),
  HERMES_API_KEY: process.env.HERMES_API_KEY,
  NEXT_PUBLIC_RPC_URL: process.env.RPC_URL,
});
for (const job of [watchTouches, catchUp, resolveExpired, settleAndSweep]) {
  const r = await job(deps);
  console.log(`${r.job}: done=${r.done} skipped=${r.skipped} failed=${r.failed}`);
}
