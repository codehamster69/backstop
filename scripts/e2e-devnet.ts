// End-to-end proof on devnet: create market -> LP deposit -> buy cover from a second wallet ->
// wait for a real Pyth update that crosses (YES run) or never crosses (NO run) -> record touch ->
// resolve -> claim. Prints every signature and balances. Exits non-zero on any mismatch.
// YES run (UP02): the trader delegates its YES to PayoutAuthority after buying, the keeper pays
// it out at the touch (`payout`, no trader signature), and after resolution anyone collects the
// vault's YES (`collect_payout`).
//
//   pnpm --filter @backstop/scripts e2e:devnet -- --outcome yes
//   pnpm --filter @backstop/scripts e2e:devnet -- --outcome no
import { PYTH_FEED_HEX, BackstopClient, postAndRecordTouch } from "@backstop/sdk";
import { seedPriceBps, touchProbability } from "@backstop/core";
import { createApproveInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PublicKey, Transaction } from "@solana/web3.js";
import { collectPayout, fetchRisk, payout, payoutAuthority, postPriceUpdate } from "./lib/payout.js";
import { cleanupVault } from "./lib/cleanup.js";
import {
  DEVNET_MUSDC, connection, faucetMusdc, latestUpdate, loadKeypair, providerFor, sleep, walletFor,
} from "./lib/common.js";


const arg = (n: string, d: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const expectYes = arg("outcome", "yes") === "yes";
const WINDOW_SECS = Number(arg("window", "360"));
const LP_USDC = Number(arg("lp", "300"));
const COVER_TOKENS = Number(arg("tokens", "20"));
// Pool prices near 0 or 1 are very thin in pm-AMM; the NO run seeds the pool at SEED_BPS (default 30%) so
// the cover purchase is not dominated by curve extremes. The YES run seeds from touchProbability.
const SEED_BPS = Number(arg("seed-bps", "3000"));
const TOUCH_BPS = Number(arg("touch-bps", "3")); // YES barrier distance from spot (0.03%), at least 2x Pyth conf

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
  // The program rejects a barrier inside the price's confidence band (UP02), so keep 2x conf clear.
  const barrier = expectYes
    ? Math.ceil((spot + Math.max(spot * TOUCH_BPS / 1e4, 2 * first.conf)) * 100) / 100
    : Math.round(spot * 0.9 * 100) / 100;
  const seed = expectYes ? seedPriceBps(touchProbability(spot, barrier, 0.9, WINDOW_SECS / 86400)) : SEED_BPS;
  console.log(`spot ${spot}, ${direction} barrier ${barrier}, window ${WINDOW_SECS}s, seed ${seed} bps, expect ${expectYes ? "YES" : "NO"}`);

  const cfg = await keeperClient.fetchConfig();
  check(cfg.keeper.equals(keeper.publicKey), "config.keeper is the keeper wallet");
  console.log("1. vault: wait for Open (settling leftovers), deposit as underwriter, start epoch");
  for (let i = 0; ; i++) {
    await cleanupVault(keeperClient);
    if ((await keeperClient.fetchVault()).state === "open") break;
    if (i > 60) throw new Error("vault did not return to Open");
    await sleep(15000);
  }
  // The mUSDC faucet allows one claim per wallet per hour, so reuse what is already in the vault.
  let vault = await keeperClient.fetchVault();
  const DEPOSIT_USDC = Number(arg("deposit", "50"));
  if (vault.tvlUsd < LP_USDC) await ensureMusdc("keeper", keeper.publicKey, Math.max(DEPOSIT_USDC, LP_USDC - vault.tvlUsd) + 1);
  if ((await musdc(keeper.publicKey)) >= DEPOSIT_USDC) note("vault_deposit", await keeperClient.vaultDeposit(DEPOSIT_USDC));
  else console.log("  keeper has too little mUSDC for a fresh deposit; reusing existing vault funds");
  vault = await keeperClient.fetchVault();
  console.log(`  vault: ${vault.state}, epoch ${vault.epoch}, tvl ${vault.tvlUsd}, share price ${vault.sharePrice}, my shares ${vault.userShares}`);
  const sharePriceBefore = vault.sharePrice;
  note("start_epoch", await keeperClient.startEpoch());

  const endTs = now() + WINDOW_SECS;
  console.log("2. create market");
  // Since UP01 creation needs a fresh (<= 120 s) posted Pyth price on the safe side of the barrier.
  const fresh = await latestUpdate(feedHex);
  const posted = await postPriceUpdate(keeperClient, fresh.base64, feedHex);
  for (const s of posted.sigs) note("post_update (creation guard)", s);
  const { touchMarket, pmMarket } = await keeperClient.createTouchMarket({
    asset: "SOL", direction, barrier, endTs, initialPriceBps: seed, priceUpdate: posted.account,
  });
  console.log(`  touchMarket ${touchMarket.toBase58()} pmMarket ${pmMarket.toBase58()}`);
  const startTs = (await keeperClient.fetchTouchMarket(touchMarket)).startTs;

  console.log("3. allocate vault liquidity to the market");
  // max_allocation_bps (20% on devnet) caps one allocation at a share of vault value.
  const risk0 = await fetchRisk(keeperClient);
  if (!risk0) throw new Error("RiskState missing: run set_risk_params after the upgrade");
  const maxAlloc = Math.floor((vault.tvlUsd * risk0.maxAllocationBps) / 1e4 * 0.99);
  note("allocate", await keeperClient.allocate(pmMarket, Math.min(LP_USDC, maxAlloc)));
  check((await keeperClient.fetchVault()).state === "live", "vault is live after start_epoch");

  console.log("4. buy cover (trader)");
  await ensureMusdc("trader", trader.publicKey, 60);
  const traderBefore = await musdc(trader.publicKey);
  const view = (await traderClient.fetchTouchMarkets()).find((v) => v.pmMarket === pmMarket.toBase58());
  if (!view) throw new Error("market not visible via fetchTouchMarkets");
  const quote = await traderClient.quoteCover(view, COVER_TOKENS);
  console.log(`  quote: ${quote.tokens} tokens for ${quote.premiumUsd.toFixed(4)} USDC, impact ${quote.priceImpact}`);
  note("buy_cover", await traderClient.buyCover(quote, Number(arg("slippage-bps", "500"))));
  const afterBuy = await musdc(trader.publicKey);
  check(Math.abs(traderBefore - afterBuy - quote.premiumUsd) < 0.01, `trader paid the quoted premium (${(traderBefore - afterBuy).toFixed(4)})`);

  const pmc = await keeperClient.pm();
  const yesMint = pmc.yesMint(pmMarket);
  const traderYes = getAssociatedTokenAddressSync(yesMint, trader.publicKey);
  const yesRaw = BigInt((await connection.getTokenAccountBalance(traderYes)).value.amount);
  // Delegate the YES to PayoutAuthority so the keeper can pay out at the touch with no click.
  const approveTx = new Transaction().add(createApproveInstruction(traderYes, payoutAuthority(traderClient), trader.publicKey, yesRaw));
  note("approve (trader delegates YES)", await (traderClient.program as any).provider.sendAndConfirm(approveTx, [], { commitment: "confirmed" }));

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
  const vaultPda = PublicKey.findProgramAddressSync([Buffer.from("vault")], keeperClient.programId)[0];
  const vaultUsdc: PublicKey = (await (keeperClient.program.account as any).vault.fetch(vaultPda)).usdcAccount;
  let paidOut = false;
  if (t1.touched) {
    console.log("5. payout at the touch (keeper calls, trader delegated, does not sign)");
    const pre = await musdc(trader.publicKey);
    note("payout (delegated, keeper)", await payout(keeperClient, {
      holder: trader.publicKey, pmMarket, yesMint, usdcMint: DEVNET_MUSDC, vaultUsdc, rawAmount: yesRaw,
    }));
    const got = (await musdc(trader.publicKey)) - pre;
    const left = BigInt((await connection.getTokenAccountBalance(traderYes)).value.amount);
    check(Math.abs(got - Number(yesRaw) / 1e6) < 1e-6 && left === 0n, `trader paid ${got.toFixed(6)} USDC at the touch for ${Number(yesRaw) / 1e6} YES, YES left ${left}`);
    paidOut = true;
  }
  check(t1.touched === expectYes, `touched=${t1.touched}, expected ${expectYes}${t1.touched ? ` (price_e8 ${t1.touchedPriceE8}, publish_time ${t1.touchedPublishTime})` : ""}`);

  console.log("6. resolve");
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

  console.log("7. claim, settle, sweep, withdraw");
  const traderPreClaim = await musdc(trader.publicKey);
  if (paidOut) {
    const riskBefore = await fetchRisk(keeperClient);
    const vb = Number((await connection.getTokenAccountBalance(vaultUsdc)).value.amount);
    note("collect_payout (vault)", await collectPayout(keeperClient, {
      pmMarket, yesMint, noMint: pmc.noMint(pmMarket), pmVault: pmc.marketVault(pmMarket), usdcMint: DEVNET_MUSDC, vaultUsdc,
    }));
    const va = Number((await connection.getTokenAccountBalance(vaultUsdc)).value.amount);
    const riskAfter = await fetchRisk(keeperClient);
    check(BigInt(va - vb) === yesRaw, `vault collected ${(va - vb) / 1e6} USDC for ${Number(yesRaw) / 1e6} payout YES`);
    check(BigInt(riskBefore.payoutsOutstanding.toString()) - BigInt(riskAfter.payoutsOutstanding.toString()) === yesRaw, "payouts_outstanding back down");
  } else if (t1.touched) {
    note("claim (trader)", await traderClient.claim({ ...view, resolved: true, touched: true }));
    const gained = (await musdc(trader.publicKey)) - traderPreClaim;
    check(Math.abs(gained - quote.tokens) < 0.01, `trader claimed ${gained.toFixed(4)} USDC for ${quote.tokens} tokens`);
  } else {
    check(Math.abs(traderPreClaim - afterBuy) < 1e-6, "NO outcome: trader's YES tokens expire worthless, nothing to claim");
  }
  note("settle (vault)", await keeperClient.settle(pmMarket));
  await cleanupVault(keeperClient); // also settles leftovers from earlier runs, then end_epoch
  try {
    note("sweep_fees", await keeperClient.sweepFees());
  } catch (e) {
    console.log(`  sweep_fees: ${(e as Error).message.slice(0, 120)}`);
  }

  vault = await keeperClient.fetchVault();
  console.log(`  vault after: ${vault.state}, epoch ${vault.epoch}, tvl ${vault.tvlUsd}, share price ${vault.sharePrice}`);
  check(vault.state === "open", "vault back to open after end_epoch");
  const before = await musdc(keeper.publicKey);
  note("vault_withdraw", await keeperClient.vaultWithdraw(Math.min(vault.userShares, 25)));
  console.log(`  underwriter received ${((await musdc(keeper.publicKey)) - before).toFixed(4)} mUSDC for 25 shares (share price ${sharePriceBefore} -> ${vault.sharePrice})`);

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
