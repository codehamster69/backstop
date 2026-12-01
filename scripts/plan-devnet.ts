// HW04 devnet check: open a "Keep me covered" plan for a wallet, then renew it as the keeper would.
//   OWNER=trader-devnet ASSET=SOL SIDE=up COVER=20 DAYS=3 pnpm --filter @backstop/scripts exec tsx plan-devnet.ts [open|renew|show|line]
// `line` lists a next-day line at the plan's distance with LIQ USDC (default 40) from the keeper wallet,
// for when the hosted keeper cannot list (no Hermes key). PRICE_BPS sets its opening price (default 200).
// Uses the public devnet RPC; never mainnet.
import { ComputeBudgetProgram, PublicKey } from "@solana/web3.js";
import {
  BackstopClient,
  PYTH_FEED_HEX,
  fetchPlan,
  fetchPlans,
  nextDailyExpiry,
  openPlan,
  pickRenewalMarket,
  planBudgetUsd,
  planPda,
  pushFeedAccount,
  renewCover,
  sizeRenewal,
} from "@backstop/sdk";
import type { Asset } from "@backstop/core";
import { connection, loadKeypair, walletFor } from "./lib/common.js";

// Hermes refuses our key since Dec 1, so read Pyth's sponsored push-feed account (SOL is fresh on devnet).
async function latestUpdate(_feedHex: string) {
  const account = pushFeedAccount(asset);
  const info = await connection.getAccountInfo(account, "confirmed");
  if (!info) throw new Error("no push account");
  const d = info.data;
  const price = Number(d.readBigInt64LE(73)) * 10 ** d.readInt32LE(89);
  const age = Math.floor(Date.now() / 1000) - Number(d.readBigInt64LE(93));
  if (age > 90) throw new Error(`push price ${age}s old`);
  return { price, account };
}

const cmd = process.argv[2] ?? "show";
const asset = (process.env.ASSET ?? "SOL") as Asset;
const direction = (process.env.SIDE ?? "up") === "down" ? "down" : "up";
const owner = loadKeypair(process.env.OWNER ?? "trader-devnet");
const keeper = loadKeypair("keeper-devnet");
const ownerClient = new BackstopClient(connection, walletFor(owner), { cluster: "devnet" });
const keeperClient = new BackstopClient(connection, walletFor(keeper), { cluster: "devnet" });
const plan = planPda(owner.publicKey, asset, direction);
const now = Math.floor(Date.now() / 1000);

if (cmd === "open") {
  const cover = Number(process.env.COVER ?? 20);
  const days = Number(process.env.DAYS ?? 3);
  const spot = (await latestUpdate(PYTH_FEED_HEX[asset])).price;
  const markets = await ownerClient.fetchTouchMarkets({ activeOnly: true });
  const next = nextDailyExpiry(now);
  const cands = markets.filter((m) => m.asset === asset && m.direction === direction && m.endTs === next && !m.touched);
  if (!cands.length) throw new Error(`no ${asset} ${direction} market for ${new Date(next * 1000).toISOString()}`);
  const dist = (m: (typeof cands)[0]) => (direction === "down" ? (spot - m.barrier) / spot : (m.barrier - spot) / spot);
  const m = cands.sort((a, b) => Math.abs(dist(a) - 0.1) - Math.abs(dist(b) - 0.1))[0]!;
  const q = await ownerClient.quoteCover(m, cover);
  const maxPrice = Math.min(0.99, Math.ceil(Math.max(q.avgPrice * 1.25, 0.02) * 10_000) / 10_000);
  const maxPremiumUsd = Math.min(Math.ceil(Math.max(q.premiumUsd * 1.25, 0.05) * 100) / 100, cover * maxPrice);
  const d = Math.round(dist(m) * 10_000) / 10_000;
  const terms = {
    asset,
    direction,
    distancePct: d,
    tolerancePct: Math.round(Math.min(d, Math.max(0.03, d * 0.4)) * 10_000) / 10_000,
    coverUsd: cover,
    maxPremiumUsd,
    maxPrice,
    endTs: next + (days - 1) * 86_400,
  } as const;
  const approveUsd = planBudgetUsd(terms, now);
  console.log("opening", { plan: plan.toBase58(), spot, barrier: m.barrier, quote: q.premiumUsd, ...terms, approveUsd });
  console.log("signature", await openPlan(ownerClient, { ...terms, approveUsd }));
} else if (cmd === "line") {
  const p = await fetchPlan(keeperClient, plan);
  if (!p) throw new Error("no plan");
  const upd = await latestUpdate(PYTH_FEED_HEX[asset]);
  const barrier = Math.round(upd.price * (p.direction === "down" ? 1 - p.distancePct : 1 + p.distancePct) * 100) / 100;
  const endTs = nextDailyExpiry(now);
  const r = await keeperClient.createTouchMarket({ asset, direction: p.direction, barrier, endTs, initialPriceBps: Number(process.env.PRICE_BPS ?? 200), priceUpdate: upd.account });
  const pm = await keeperClient.pm();
  const { collateralMint } = await keeperClient.fetchConfig();
  const dep = await pm.ix.depositLiquidity({ signer: keeperClient.wallet.publicKey, market: r.pmMarket, amount: Math.floor(Number(process.env.LIQ ?? 40) * 1e6), collateralMint });
  const seed = await keeperClient.sendTx([ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }), dep]);
  console.log(JSON.stringify({ barrier, endTs, spot: upd.price, pmMarket: r.pmMarket.toBase58(), touchMarket: r.touchMarket.toBase58(), seedSig: seed }));
} else if (cmd === "renew") {
  const p = await fetchPlan(keeperClient, plan);
  if (!p) throw new Error("no plan");
  const upd = await latestUpdate(PYTH_FEED_HEX[asset]);
  const m = pickRenewalMarket(p, await keeperClient.fetchTouchMarkets({ activeOnly: true }), upd.price, now);
  if (!m) throw new Error("no market fits the plan now");
  const size = await sizeRenewal(keeperClient, p, m);
  if (!size) throw new Error("cannot size within caps");
  console.log("renewing", { market: m.pmMarket, barrier: m.barrier, amountIn: size.amountIn.toString(), spot: upd.price });
  console.log("signature", await renewCover(keeperClient, p, new PublicKey(m.pmMarket), size.amountIn, upd.account));
}
console.log(await fetchPlans(ownerClient, owner.publicKey));
