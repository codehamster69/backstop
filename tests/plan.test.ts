// HW04: "Keep me covered" cover plans (SPEC 4.2b).
import { describe, expect, it } from "vitest";
import { ComputeBudgetProgram, Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { createApproveInstruction, createRevokeInstruction, createTransferInstruction } from "@solana/spl-token";
import { START_TS, fundedKeypair, pmMarketAccounts, send } from "./harness";
import {
  BTC_FEED,
  DOWN,
  Env,
  PROTOCOL_DAO,
  SOL_FEED,
  UP,
  ata,
  createAta,
  createTouchMarketIx,
  depositLiquidityIx,
  marketAuthorityPda,
  mintTo,
  recordTouchIx,
  resolveIx,
  sendFail,
  setTime,
  setupEnv,
  tokenBalance,
  touchMarketPda,
  writePriceUpdate,
} from "./harness/backstop";
import { DEFAULT_RISK, fetchRisk, initVaultIx, payoutAuthorityPda, setRiskParamsIx, shareMintPda, vaultDepositIx } from "./harness/vault";
import {
  PlanTerms,
  closePlanIx,
  fetchPlan,
  openPlanIx,
  payoutPlanIx,
  planAuthorityPda,
  planPda,
  releaseCoverIx,
  renewCoverIx,
  updatePlanIx,
} from "./harness/plan";

const CU = ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 });
const USDC = 1_000_000n;
const DAY = 86_400n;
const BARRIER = 14_250_000_000n; // 142.50
const SPOT = 15_675_000_000n; // 156.75: the Down barrier is 909 bps below
const expectErr = (logs: string, name: string) => expect(logs).toMatch(new RegExp(`Error Code: ${name}\\b`));
const anyErr = (logs: string, names: string[]) => expect(logs).toMatch(new RegExp(`Error Code: (${names.join("|")})\\b`));

interface PEnv extends Env {
  nextId: bigint;
}

function setup(): PEnv {
  const env = setupEnv();
  send(env.svm, [initVaultIx({ admin: env.admin.publicKey, usdc: env.usdc }), setRiskParamsIx(env.admin.publicKey, DEFAULT_RISK)], env.admin);
  // Vault liquid USDC for payouts.
  const lp = wallet(env, 1_000n * USDC);
  send(env.svm, [vaultDepositIx({ user: lp.kp.publicKey, usdc: env.usdc, userUsdc: lp.usdc, amount: 1_000n * USDC })], lp.kp);
  createAta(env.svm, env.admin, env.usdc, PROTOCOL_DAO);
  return { ...env, nextId: 1n };
}

function wallet(env: Env, usdc: bigint) {
  const kp = fundedKeypair(env.svm);
  const usdcAta = createAta(env.svm, kp, env.usdc, kp.publicKey);
  if (usdc > 0n) mintTo(env.svm, env.admin, env.usdc, usdcAta, usdc);
  return { kp, usdc: usdcAta, shares: ata(shareMintPda(), kp.publicKey) };
}
type Wallet = ReturnType<typeof wallet>;

const now = (env: Env) => env.svm.getClock().unixTimestamp;
const price = (env: Env, p = SPOT, feedId: Buffer = SOL_FEED, publishTime = now(env)) => writePriceUpdate(env.svm, { feedId, price: p, publishTime });

/** A Backstop market with 200 USDC of outside liquidity. */
function market(env: PEnv, o: { endTs: bigint; feedId?: Buffer; direction?: number; barrier?: bigint; spot?: bigint }) {
  const marketId = env.nextId++;
  const feedId = o.feedId ?? SOL_FEED;
  const direction = o.direction ?? DOWN;
  const barrierE8 = o.barrier ?? BARRIER;
  send(
    env.svm,
    [
      createTouchMarketIx({
        keeper: env.keeper.publicKey,
        collateralMint: env.usdc,
        marketId,
        feedId,
        direction,
        barrierE8,
        endTs: o.endTs,
        initialPriceBps: 3416,
        name: `T #${marketId}`,
        priceUpdate: price(env, o.spot ?? (direction === DOWN ? SPOT : BARRIER - (SPOT - BARRIER)), feedId),
      }),
    ],
    env.keeper,
  );
  const lp = wallet(env, 200n * USDC);
  send(env.svm, [CU, depositLiquidityIx({ signer: lp.kp.publicKey, marketId, collateralMint: env.usdc, userCollateral: lp.usdc, amount: 200n * USDC })], lp.kp);
  const pmMarket = pmMarketAccounts(marketId).market;
  return { marketId, pmMarket, touchMarket: touchMarketPda(pmMarket) };
}
type Mkt = ReturnType<typeof market>;

const TERMS = (env: Env, t: Partial<PlanTerms> = {}): PlanTerms => ({
  distanceBps: 900,
  distanceTolBps: 300,
  coverUsdc: 20n * USDC,
  maxPremiumUsdc: 9n * USDC,
  maxPriceBps: 6000,
  endTs: now(env) + 7n * DAY,
  ...t,
});

function openPlan(env: PEnv, w: Wallet, t: Partial<PlanTerms> = {}, budget = 100n * USDC, feedId = SOL_FEED, direction = DOWN) {
  send(
    env.svm,
    [
      openPlanIx({ owner: w.kp.publicKey, usdc: env.usdc, feedId, direction, terms: TERMS(env, t) }),
      createApproveInstruction(w.usdc, planAuthorityPda(), w.kp.publicKey, budget),
    ],
    w.kp,
  );
  return planPda(w.kp.publicKey, feedId, direction);
}

const renewIx = (env: Env, w: Wallet, plan: PublicKey, m: Mkt, amountIn: bigint, pu?: PublicKey, caller = env.keeper.publicKey) => [
  CU,
  renewCoverIx({ caller, plan, ownerUsdc: w.usdc, usdc: env.usdc, marketId: m.marketId, priceUpdate: pu ?? price(env), amountIn }),
];

/**
 * The keeper's sizing: the smallest premium that buys the plan's cover, found by bisection
 * on failed simulations (CoverTooSmall / CoverTooLarge leave no state behind).
 */
function renewExact(env: Env, w: Wallet, plan: PublicKey, m: Mkt) {
  let lo = 1n;
  let hi = fetchPlan(env.svm, plan).maxPremiumUsdc;
  for (let i = 0; i < 40 && lo <= hi; i++) {
    const mid = (lo + hi) / 2n;
    try {
      return { amountIn: mid, res: send(env.svm, renewIx(env, w, plan, m, mid), env.keeper) };
    } catch (e) {
      const msg = String(e);
      if (msg.includes("CoverTooSmall")) lo = mid + 1n;
      else if (msg.includes("CoverTooLarge")) hi = mid - 1n;
      else throw e;
    }
  }
  throw new Error("no premium buys the cover");
}

function touch(env: Env, m: Mkt) {
  const pu = writePriceUpdate(env.svm, { feedId: SOL_FEED, price: BARRIER - 1n, publishTime: now(env) });
  send(env.svm, [recordTouchIx({ touchMarket: m.touchMarket, priceUpdate: pu })], fundedKeypair(env.svm));
}

describe("keep me covered: plans", () => {
  it("opens, renews on the next daily market without the owner, pays at the touch, renews again next day", () => {
    const env = setup();
    const { svm } = env;
    const day1 = market(env, { endTs: START_TS + DAY });
    const day2 = market(env, { endTs: START_TS + 2n * DAY });
    const alice = wallet(env, 100n * USDC);
    const plan = openPlan(env, alice, {}, 50n * USDC);
    let p = fetchPlan(svm, plan);
    expect(p.active).toBe(true);
    expect(p.owner.equals(alice.kp.publicKey)).toBe(true);
    expect(p.renewals).toBe(0);

    // Day 2 is not the next expiry yet.
    expectErr(sendFail(svm, renewIx(env, alice, plan, day2, 5n * USDC), env.keeper), "NotNextExpiry");

    const { amountIn, res } = renewExact(env, alice, plan, day1);
    console.log(`renew_cover (creates plan YES ATA): ${res.computeUnitsConsumed()} CU, premium ${Number(amountIn) / 1e6}`);
    const yesAta = ata(pmMarketAccounts(day1.marketId).yesMint, plan);
    const yes = tokenBalance(svm, yesAta);
    expect(yes).toBeGreaterThanOrEqual((20n * USDC * 98n) / 100n);
    expect(yes).toBeLessThanOrEqual((20n * USDC * 102n) / 100n);
    expect(tokenBalance(svm, alice.usdc)).toBe(100n * USDC - amountIn);
    expect(tokenBalance(svm, ata(env.usdc, plan))).toBe(0n);
    // The transient NO account is closed again.
    expect(svm.getAccount(ata(pmMarketAccounts(day1.marketId).noMint, plan))).toBeNull();
    p = fetchPlan(svm, plan);
    expect(p.renewals).toBe(1);
    expect(p.lastEndTs).toBe(START_TS + DAY);
    expect(p.lastMarket.equals(day1.pmMarket)).toBe(true);
    expect(p.totalPremium).toBe(amountIn);
    expect(p.totalCover).toBe(yes);

    // Replay for the same expiry.
    expectErr(sendFail(svm, renewIx(env, alice, plan, day1, USDC), env.keeper), "AlreadyRenewed");

    // Touch: anyone pays the plan's YES to Alice, no click from her.
    touch(env, day1);
    const before = tokenBalance(svm, alice.usdc);
    const stranger = fundedKeypair(svm);
    send(svm, [CU, payoutPlanIx({ caller: stranger.publicKey, plan, owner: alice.kp.publicKey, usdc: env.usdc, marketId: day1.marketId, amount: yes })], stranger);
    expect(tokenBalance(svm, alice.usdc)).toBe(before + yes);
    expect(tokenBalance(svm, yesAta)).toBe(0n);
    expect(tokenBalance(svm, ata(pmMarketAccounts(day1.marketId).yesMint, payoutAuthorityPda()))).toBe(yes);
    expect(fetchRisk(svm).payoutsOutstanding).toBe(yes);

    // Next day: day 2 is now the next expiry and renews.
    setTime(svm, START_TS + DAY + 60n);
    send(svm, [resolveIx({ pmMarket: day1.pmMarket })], env.keeper);
    renewExact(env, alice, plan, day2);
    p = fetchPlan(svm, plan);
    expect(p.renewals).toBe(2);
    expect(p.lastEndTs).toBe(START_TS + 2n * DAY);
  });

  it("spends exactly the max premium when the budget cannot buy the full cover, and refuses less", () => {
    const env = setup();
    const m = market(env, { endTs: START_TS + DAY });
    const bob = wallet(env, 100n * USDC);
    const plan = openPlan(env, bob, { coverUsdc: 100n * USDC, maxPremiumUsdc: 4n * USDC, maxPriceBps: 9000 });
    expectErr(sendFail(env.svm, renewIx(env, bob, plan, m, 3n * USDC), env.keeper), "CoverTooSmall");
    expectErr(sendFail(env.svm, renewIx(env, bob, plan, m, 4n * USDC + 1n), env.keeper), "PremiumCapExceeded");
    send(env.svm, renewIx(env, bob, plan, m, 4n * USDC), env.keeper);
    expect(tokenBalance(env.svm, bob.usdc)).toBe(96n * USDC);
    expect(fetchPlan(env.svm, plan).totalCover).toBeGreaterThan(4n * USDC);
  });

  it("rejects every wrong market, price and funding", () => {
    const env = setup();
    const { svm } = env;
    const t = START_TS + DAY;
    const good = market(env, { endTs: t });
    const btc = market(env, { endTs: t, feedId: BTC_FEED });
    const up = market(env, { endTs: t, direction: UP });
    const offGrid = market(env, { endTs: t - 3600n });
    const far = market(env, { endTs: t, barrier: 12_000_000_000n, spot: SPOT }); // 2344 bps away
    const touched = market(env, { endTs: t });
    const carol = wallet(env, 100n * USDC);
    const plan = openPlan(env, carol, { coverUsdc: 100n * USDC, maxPremiumUsdc: 5n * USDC }, 50n * USDC);
    const r = (m: Mkt, amt = 5n * USDC, pu?: PublicKey) => sendFail(svm, renewIx(env, carol, plan, m, amt, pu), env.keeper);

    expectErr(r(btc), "PlanMarketMismatch");
    expectErr(r(up), "PlanMarketMismatch");
    expectErr(r(offGrid), "NotDailyMarket");
    expectErr(r(far), "BarrierOutOfRange");
    touch(env, touched);
    expectErr(r(touched), "MarketNotOpen");
    // Price: wrong feed, stale, partial, crossed.
    expectErr(r(good, 5n * USDC, price(env, SPOT, BTC_FEED)), "FeedMismatch");
    expectErr(r(good, 5n * USDC, price(env, SPOT, SOL_FEED, now(env) - 121n)), "StalePrice");
    const partial = writePriceUpdate(svm, { feedId: SOL_FEED, price: SPOT, publishTime: now(env), verification: { partial: 3 } });
    expectErr(r(good, 5n * USDC, partial), "PriceNotFullyVerified");
    expectErr(r(good, 5n * USDC, price(env, BARRIER)), "BarrierAlreadyCrossed");
    expectErr(r(good, 5n * USDC, price(env, 14_400_000_000n)), "BarrierOutOfRange"); // 104 bps
    // A pm-AMM market that is not Backstop's has no TouchMarket.
    const wrongTm = renewIx(env, carol, plan, good, 5n * USDC);
    wrongTm[1]!.keys.find((k) => k.pubkey.equals(good.touchMarket))!.pubkey = Keypair.generate().publicKey;
    anyErr(sendFail(svm, wrongTm, env.keeper), ["AccountNotInitialized", "ConstraintSeeds"]);
    // A swapped-in pm market under a valid TouchMarket.
    const mixed = renewIx(env, carol, plan, good, 5n * USDC);
    mixed[1]!.keys.find((k) => k.pubkey.equals(good.touchMarket))!.pubkey = btc.touchMarket;
    anyErr(sendFail(svm, mixed, env.keeper), ["ConstraintSeeds", "WrongPmMarket"]);
    // Funding: delegation too small, revoked, someone else's account.
    send(svm, [createApproveInstruction(carol.usdc, planAuthorityPda(), carol.kp.publicKey, 2n * USDC)], carol.kp);
    expectErr(r(good), "PlanNotFunded");
    send(svm, [createRevokeInstruction(carol.usdc, carol.kp.publicKey)], carol.kp);
    expectErr(r(good), "PlanNotFunded");
    const mallory = wallet(env, 100n * USDC);
    send(svm, [createApproveInstruction(mallory.usdc, planAuthorityPda(), mallory.kp.publicKey, 50n * USDC)], mallory.kp);
    expectErr(sendFail(svm, renewIx(env, mallory, plan, good, 5n * USDC), env.keeper), "NotPlanOwner");
    // Approved but broke.
    send(svm, [createApproveInstruction(carol.usdc, planAuthorityPda(), carol.kp.publicKey, 50n * USDC)], carol.kp);
    send(svm, [createTransferInstruction(carol.usdc, mallory.usdc, carol.kp.publicKey, 98n * USDC)], carol.kp);
    expectErr(r(good), "PlanInsufficientFunds");
    // The plan ended, closed.
    send(svm, [createTransferInstruction(mallory.usdc, carol.usdc, mallory.kp.publicKey, 98n * USDC)], mallory.kp);
    send(svm, [updatePlanIx({ owner: carol.kp.publicKey, plan, terms: TERMS(env, { coverUsdc: 100n * USDC, maxPremiumUsdc: 5n * USDC, endTs: t - 1n }) })], carol.kp);
    expectErr(r(good), "PlanEnded");
    send(svm, [closePlanIx({ owner: carol.kp.publicKey, plan })], carol.kp);
    expectErr(r(good), "PlanInactive");
    // Still works for the right market once reopened.
    send(svm, [openPlanIx({ owner: carol.kp.publicKey, usdc: env.usdc, feedId: SOL_FEED, direction: DOWN, terms: TERMS(env, { coverUsdc: 100n * USDC, maxPremiumUsdc: 5n * USDC }) })], carol.kp);
    send(svm, renewIx(env, carol, plan, good, 5n * USDC), env.keeper);
  });

  it("price cap: pm-AMM refuses a fill above max_price_bps", () => {
    const env = setup();
    const m = market(env, { endTs: START_TS + DAY });
    const dave = wallet(env, 100n * USDC);
    // YES trades near 0.34; a 0.20 cap cannot fill.
    const plan = openPlan(env, dave, { maxPriceBps: 2000 });
    anyErr(sendFail(env.svm, renewIx(env, dave, plan, m, 9n * USDC), env.keeper), ["SlippageExceeded", "InsufficientOutput", "PriceCapExceeded"]);
    expect(tokenBalance(env.svm, dave.usdc)).toBe(100n * USDC);
  });

  it("owner-only management, limits, release", () => {
    const env = setup();
    const { svm } = env;
    const erin = wallet(env, 100n * USDC);
    const open = (t: Partial<PlanTerms>, dir = DOWN) =>
      sendFail(svm, [openPlanIx({ owner: erin.kp.publicKey, usdc: env.usdc, feedId: SOL_FEED, direction: dir, terms: TERMS(env, t) })], erin.kp);
    expectErr(open({ distanceBps: 0 }), "InvalidPlanDistance");
    expectErr(open({ distanceBps: 5001 }), "InvalidPlanDistance");
    expectErr(open({ distanceTolBps: 901 }), "InvalidPlanDistance");
    expectErr(open({ coverUsdc: USDC - 1n, maxPremiumUsdc: 1n }), "InvalidPlanAmounts");
    expectErr(open({ maxPremiumUsdc: 0n }), "InvalidPlanAmounts");
    expectErr(open({ maxPremiumUsdc: 20n * USDC }), "InvalidPlanAmounts");
    expectErr(open({ maxPriceBps: 99 }), "InvalidPlanPrice");
    expectErr(open({ maxPriceBps: 9901 }), "InvalidPlanPrice");
    expectErr(open({ endTs: now(env) }), "InvalidPlanEnd");
    expectErr(open({ endTs: now(env) + 31n * DAY }), "InvalidPlanEnd");
    expectErr(open({}, 2), "InvalidDirection");

    const plan = openPlan(env, erin);
    expectErr(open({}), "PlanAlreadyActive");
    const frank = fundedKeypair(svm);
    expectErr(sendFail(svm, [updatePlanIx({ owner: frank.publicKey, plan, terms: TERMS(env) })], frank), "NotPlanOwner");
    expectErr(sendFail(svm, [closePlanIx({ owner: frank.publicKey, plan })], frank), "NotPlanOwner");
    send(svm, [updatePlanIx({ owner: erin.kp.publicKey, plan, terms: TERMS(env, { coverUsdc: 30n * USDC }) })], erin.kp);
    expect(fetchPlan(svm, plan).coverUsdc).toBe(30n * USDC);

    // Release: owner moves the plan's YES to her wallet; nobody else can.
    const m = market(env, { endTs: START_TS + DAY });
    send(svm, renewIx(env, erin, plan, m, 9n * USDC), env.keeper);
    const yes = tokenBalance(svm, ata(pmMarketAccounts(m.marketId).yesMint, plan));
    expect(yes).toBeGreaterThan(0n);
    expectErr(sendFail(svm, [releaseCoverIx({ owner: frank.publicKey, plan, marketId: m.marketId })], frank), "NotPlanOwner");
    send(svm, [closePlanIx({ owner: erin.kp.publicKey, plan })], erin.kp);
    expectErr(sendFail(svm, [closePlanIx({ owner: erin.kp.publicKey, plan })], erin.kp), "PlanInactive");
    send(svm, [releaseCoverIx({ owner: erin.kp.publicKey, plan, marketId: m.marketId })], erin.kp);
    expect(tokenBalance(svm, ata(pmMarketAccounts(m.marketId).yesMint, erin.kp.publicKey))).toBe(yes);
    expectErr(sendFail(svm, [releaseCoverIx({ owner: erin.kp.publicKey, plan, marketId: m.marketId })], erin.kp), "ZeroAmount");
  });

  it("payout_plan: needs a touch and pays only the plan owner", () => {
    const env = setup();
    const { svm } = env;
    const m = market(env, { endTs: START_TS + DAY });
    const gina = wallet(env, 100n * USDC);
    const plan = openPlan(env, gina);
    renewExact(env, gina, plan, m);
    const yes = tokenBalance(svm, ata(pmMarketAccounts(m.marketId).yesMint, plan));
    const k = env.keeper.publicKey;
    const ix = (amount: bigint, owner = gina.kp.publicKey) => [CU, payoutPlanIx({ caller: k, plan, owner, usdc: env.usdc, marketId: m.marketId, amount })];
    expectErr(sendFail(svm, ix(yes), env.keeper), "NotTouched");
    touch(env, m);
    expectErr(sendFail(svm, ix(yes, k), env.keeper), "NotPlanOwner");
    expectErr(sendFail(svm, ix(0n), env.keeper), "ZeroAmount");
    const before = tokenBalance(svm, gina.usdc);
    send(svm, ix(yes), env.keeper);
    expect(tokenBalance(svm, gina.usdc)).toBe(before + yes);
    expect(tokenBalance(svm, ata(env.usdc, k))).toBe(0n);
  });
});
