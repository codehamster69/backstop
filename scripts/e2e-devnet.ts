// End-to-end proof on devnet: create market -> LP deposit -> buy cover from a second wallet ->
// wait for a real Pyth update that crosses (YES run) or never crosses (NO run) -> record touch ->
// resolve -> claim. Prints every signature and balances. Exits non-zero on any mismatch.
//
//   pnpm --filter @backstop/scripts e2e:devnet -- --outcome yes
//   pnpm --filter @backstop/scripts e2e:devnet -- --outcome no
import { PYTH_FEED_HEX, BackstopClient, postAndRecordTouch } from "@backstop/sdk";
import { seedPriceBps, touchProbability } from "@backstop/core";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";
import { createRequire } from "node:module";
import {
  DEVNET_MUSDC, connection, faucetMusdc, latestUpdate, loadKeypair, providerFor, sleep, walletFor,
} from "./lib/common.js";

// @pm-amm/sdk's ESM build cannot be imported under raw Node (CJS @anchor-lang/core named import).
const { PmAmmClient } = createRequire(import.meta.url)("@pm-amm/sdk") as typeof import("@pm-amm/sdk");
const PM_AMM = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");

const arg = (n: string, d: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const expectYes = arg("outcome", "yes") === "yes";
const WINDOW_SECS = Number(arg("window", "360"));
const LP_USDC = Number(arg("lp", "300"));
const COVER_TOKENS = Number(arg("tokens", "20"));
const TOUCH_BPS = Number(arg("touch-bps", "3")); // YES barrier distance from spot (0.03%)

const keeper = loadKeypair("keeper-devnet");
const trader = loadKeypair("trader-devnet");
const keeperClient = new BackstopClient(connection, walletFor(keeper), { cluster: "devnet" });
const traderClient = new BackstopClient(connection, walletFor(trader), { cluster: "devnet" });
const sigs: [string, string][] = [];
const note = (label: string, sig: string) => {
  sigs.push([label, sig]);
  console.log(`  ${label}: ${sig}`);
};
const failures: string[] = [];
const check = (ok: boolean, msg: string) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${msg}`);
  if (!ok) failures.push(msg);
};
const now = () => Math.floor(Date.now() / 1000);

async function musdc(owner: PublicKey): Promise<number> {
  try {
    const b = await connection.getTokenAccountBalance(getAssociatedTokenAddressSync(DEVNET_MUSDC, owner, true));
    return Number(b.value.uiAmount ?? 0);
  } catch {
    return 0;
  }
}

async function ensureMusdc(who: string, owner: PublicKey, min: number) {
  if ((await musdc(owner)) >= min) return;
  await faucetMusdc(owner);
  await sleep(3000);
  if ((await musdc(owner)) < min) throw new Error(`${who} still has under ${min} mUSDC after the faucet`);
}

async function main() {
  const feedHex = PYTH_FEED_HEX.SOL;
  const first = await latestUpdate(feedHex);
  const spot = first.price;
  const direction = expectYes ? "up" : "down";
  const barrier = Math.round(spot * (expectYes ? 1 + TOUCH_BPS / 1e4 : 0.9) * 100) / 100;
  const endTs = now() + WINDOW_SECS;
  const seed = seedPriceBps(touchProbability(spot, barrier, 0.9, WINDOW_SECS / 86400));
  console.log(`spot ${spot}, ${direction} barrier ${barrier}, window ${WINDOW_SECS}s, seed ${seed} bps, expect ${expectYes ? "YES" : "NO"}`);

  const cfg = await keeperClient.fetchConfig();
  check(cfg.keeper.equals(keeper.publicKey), "config.keeper is the keeper wallet");
  console.log("1. create market");
  const { touchMarket, pmMarket } = await keeperClient.createTouchMarket({
    asset: "SOL", direction, barrier, endTs, initialPriceBps: seed,
  });
  console.log(`  touchMarket ${touchMarket.toBase58()} pmMarket ${pmMarket.toBase58()}`);
  const startTs = (await keeperClient.fetchTouchMarket(touchMarket)).startTs;

  console.log("2. deposit liquidity (keeper)");
  await ensureMusdc("keeper", keeper.publicKey, LP_USDC);
  const pmKeeper = PmAmmClient.fromProvider(providerFor(keeper), PM_AMM, cfg.collateralMint);
  note("deposit_liquidity", await pmKeeper.send.depositLiquidity(pmMarket, LP_USDC));

  console.log("3. buy cover (trader)");
  await ensureMusdc("trader", trader.publicKey, 60);
  const traderBefore = await musdc(trader.publicKey);
  const view = (await traderClient.fetchTouchMarkets()).find((v) => v.pmMarket === pmMarket.toBase58());
  if (!view) throw new Error("market not visible via fetchTouchMarkets");
  const quote = await traderClient.quoteCover(view, COVER_TOKENS);
  console.log(`  quote: ${quote.tokens} tokens for ${quote.premiumUsd.toFixed(4)} USDC, impact ${quote.priceImpact}`);
  note("buy_cover", await traderClient.buyCover(quote, 100));
  const afterBuy = await musdc(trader.publicKey);
  check(Math.abs(traderBefore - afterBuy - quote.premiumUsd) < 0.01, `trader paid the quoted premium (${(traderBefore - afterBuy).toFixed(4)})`);

  console.log(`4. watch Pyth until end_ts (${new Date(endTs * 1000).toISOString()})`);
  let touched = false;
  while (now() < endTs - 2 && !touched) {
    let u;
    try {
      u = await latestUpdate(feedHex);
    } catch (e) {
      console.log(`  hermes error: ${(e as Error).message}`);
      await sleep(5000);
      continue;
    }
    const crossed = direction === "up" ? u.price >= barrier : u.price <= barrier;
    if (crossed && u.publishTime >= startTs && u.publishTime <= endTs) {
      console.log(`  crossing: price ${u.price} at publish_time ${u.publishTime}`);
      for (const s of await postAndRecordTouch(keeperClient, touchMarket, u.base64)) note("post_update+record_touch", s);
      touched = (await keeperClient.fetchTouchMarket(touchMarket)).touched;
    } else await sleep(4000);
  }
  const t1 = await keeperClient.fetchTouchMarket(touchMarket);
  check(t1.touched === expectYes, `touched=${t1.touched}, expected ${expectYes}${t1.touched ? ` (price_e8 ${t1.touchedPriceE8}, publish_time ${t1.touchedPublishTime})` : ""}`);

  console.log("5. resolve");
  const resolveAt = expectYes && t1.touched ? endTs : endTs + cfg.graceSecs;
  while (now() < resolveAt + 3) await sleep(3000);
  for (let attempt = 0; ; attempt++) {
    try {
      note("resolve", await keeperClient.resolve(touchMarket));
      break;
    } catch (e) {
      if (attempt >= 5) throw e;
      console.log(`  resolve not accepted yet (${(e as Error).message.slice(0, 120)}), retrying`);
      await sleep(8000);
    }
  }
  const t2 = await keeperClient.fetchTouchMarket(touchMarket);
  check(t2.resolved, "touch market resolved");
  const pm = await keeperClient.pm();
  const m: any = await pm.fetchMarket(pmMarket);
  check(Boolean(m.resolved) && (m.winningSide === 1) === t1.touched, `pm-AMM market resolved (winningSide ${m.winningSide})`);

  console.log("6. claim");
  const traderPreClaim = await musdc(trader.publicKey);
  if (t1.touched) {
    note("claim (trader)", await traderClient.claim({ ...view, resolved: true, touched: true }));
    const gained = (await musdc(trader.publicKey)) - traderPreClaim;
    check(Math.abs(gained - quote.tokens) < 0.01, `trader claimed ${gained.toFixed(4)} USDC for ${quote.tokens} tokens`);
  } else {
    check(Math.abs(traderPreClaim - afterBuy) < 1e-6, "NO outcome: trader's YES tokens expire worthless, nothing to claim");
  }
  for (const [label, fn] of [
    ["claim_lp_residuals (keeper)", () => pmKeeper.send.claimLpResiduals(pmMarket)],
    ["claim_winnings (keeper)", () => pmKeeper.send.claimWinnings(pmMarket)],
  ] as const) {
    try {
      note(label, await fn());
    } catch (e) {
      console.log(`  ${label}: ${(e as Error).message.slice(0, 120)}`);
    }
  }
  try {
    note("sweep_fees", await keeperClient.sweepFees());
  } catch (e) {
    console.log(`  sweep_fees: ${(e as Error).message.slice(0, 120)}`);
  }

  console.log("\nsignatures");
  for (const [l, s] of sigs) console.log(`  ${l}: ${s}`);
  console.log("\nfinal balances");
  console.log(`  trader mUSDC: ${await musdc(trader.publicKey)} (before ${traderBefore})`);
  console.log(`  keeper mUSDC: ${await musdc(keeper.publicKey)}`);
  const feeDest = (await keeperClient.fetchConfig()).feeDestination;
  const feeBal = await connection.getTokenAccountBalance(feeDest);
  console.log(`  fee destination (${feeDest.toBase58()}) mUSDC: ${feeBal.value.uiAmount}`);
}

main()
  .then(() => {
    if (failures.length) {
      console.error(`\n${failures.length} check(s) failed:\n- ${failures.join("\n- ")}`);
      process.exit(1);
    }
    console.log("\nE2E OK");
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
