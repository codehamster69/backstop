// Seeds the devnet demo: weekly ladders for SOL, BTC and ETH, funded from the keeper wallet, for the next few Friday expiries.
// Reuses the keeper's own listMarkets job, shifting its clock one week per pass so each pass lists the following Friday.
//   FIRST_WEEK=2 LIQ=150,150 (later Fridays) | LIQ=200,150 pnpm --filter @backstop/scripts exec tsx seed-demo-devnet.ts
// Devnet only (scripts/lib/common.ts refuses a mainnet RPC). Spends the keeper wallet's SOL (rent) and mUSDC.
import fs from "node:fs";
import { buildDeps } from "../services/keeper/src/runtime.js";
import { listMarkets } from "../services/keeper/src/jobs/listMarkets.js";
import { KEYS_DIR, faucetMusdc, loadKeypair } from "./lib/common.js";

// LIQ is the per-market seed for each pass, nearest expiry first.
const liq = (process.env.LIQ ?? "200,150").split(",");
const first = Number(process.env.FIRST_WEEK ?? "0"); // 2 = start at the Friday two weeks out
const weeks = liq.length;
const env = {
  ASSETS: "SOL,BTC,ETH",
  PCT_STEPS: process.env.PCT_STEPS ?? "0.05,0.10",
  EXPIRY_SCHEDULE: "weekly",
    LIQUIDITY_SOURCE: "wallet",
  DRY_RUN: process.env.DRY_RUN ?? "false",
  NEXT_PUBLIC_CLUSTER: "devnet",
  KEEPER_KEYPAIR: fs.readFileSync(`${KEYS_DIR}/keeper-devnet.json`, "utf8"),
  HERMES_API_KEY: process.env.HERMES_API_KEY,
  NEXT_PUBLIC_RPC_URL: process.env.RPC_URL,
};
if (process.env.FAUCET === "1") await faucetMusdc(loadKeypair("keeper-devnet").publicKey).catch((e) => console.log(String(e)));
for (let k = 0; k < weeks; k++) {
  const deps = buildDeps({ ...env, LIQUIDITY_PER_MARKET_USDC: liq[k]! });
  const real = deps.now;
  deps.now = () => real() + (first + k) * 7 * 86_400;
  const res = await listMarkets(deps);
  console.log(`week +${k}: done=${res.done} skipped=${res.skipped} failed=${res.failed ?? 0}`);
}
