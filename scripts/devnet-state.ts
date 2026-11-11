// Read-only snapshot of the devnet demo: keeper wallet, vault, and how much cover each live market can fill.
//   pnpm --filter @backstop/scripts exec tsx devnet-state.ts
import { BackstopClient } from "@backstop/sdk";
import { adaptClient } from "../services/keeper/src/adapter.js";
import { connection, loadKeypair, walletFor } from "./lib/common.js";

const sdk = new BackstopClient(connection, walletFor(loadKeypair("keeper-devnet")), { cluster: "devnet" });
const k = adaptClient(sdk);
console.log("keeper SOL", await k.walletSolBalance(), "mUSDC", await k.walletUsdcBalance());
const v = await sdk.fetchVault().catch((e) => String(e));
console.log("vault", v);
const now = Date.now() / 1000;
const live = (await sdk.fetchTouchMarkets()).filter((m) => !m.resolved && m.endTs > now);
console.log("live markets", live.length, "unfunded", live.filter((m) => m.liquidityUsd === 0).length);
for (const m of live) {
  const fill = await sdk.maxCoverTokens(m, 10_000);
  console.log(m.asset, m.direction, m.barrier, new Date(m.endTs * 1000).toISOString().slice(5, 16), "price", m.yesPrice.toFixed(2), "liq", m.liquidityUsd.toFixed(0), "fillable", fill);
}
