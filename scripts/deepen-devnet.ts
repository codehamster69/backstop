// Adds liquidity from the keeper wallet to the live devnet markets of one asset whose price is nearest 40%
// (the lines a typical 10x position selects).
//   ASSET=SOL USDC=90 COUNT=6 pnpm --filter @backstop/scripts exec tsx deepen-devnet.ts
import { BackstopClient } from "@backstop/sdk";
import { PublicKey } from "@solana/web3.js";
import { adaptClient } from "../services/keeper/src/adapter.js";
import { connection, loadKeypair, walletFor } from "./lib/common.js";

const asset = process.env.ASSET ?? "SOL";
const usdc = Number(process.env.USDC ?? "90");
const count = Number(process.env.COUNT ?? "6");
// Optional: only expiries on this MM-DD (e.g. 12-04) and/or these barriers (comma list).
const day = process.env.DAY;
const barriers = process.env.BARRIERS?.split(",").map(Number);
const sdk = new BackstopClient(connection, walletFor(loadKeypair("keeper-devnet")), { cluster: "devnet" });
const keeper = adaptClient(sdk);
const now = Date.now() / 1000;
const live = (await sdk.fetchTouchMarkets()).filter((m) => m.asset === asset && !m.resolved && !m.touched && m.endTs - now > 3600 && (!day || new Date(m.endTs * 1000).toISOString().slice(5, 10) === day) && (!barriers || barriers.includes(m.barrier)));
live.sort((a, b) => Math.abs(a.yesPrice - 0.4) - Math.abs(b.yesPrice - 0.4) || a.endTs - b.endTs);
for (const m of live.slice(0, count)) {
  const have = await keeper.walletUsdcBalance();
  if (have < usdc) break;
  const sig = await keeper.depositLiquidity(new PublicKey(m.pmMarket), usdc);
  console.log(`${m.direction} ${m.barrier} ${new Date(m.endTs * 1000).toISOString().slice(5, 13)} +$${usdc}`, sig.slice(0, 12));
}
