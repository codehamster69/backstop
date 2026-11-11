// UP01: payout at the touch, vault risk limits, market creation guards.
import { describe, expect, it } from "vitest";
import { ComputeBudgetProgram, Keypair, PublicKey, TransactionInstruction } from "@solana/web3.js";
import { createApproveInstruction, createTransferInstruction } from "@solana/spl-token";
import { START_TS, fundedKeypair, pmMarketAccounts, send } from "./harness";
import {
  BTC_FEED,
  DOWN,
  Env,
  PROTOCOL_DAO,
  SOL_FEED,
  SWAP_USDC_TO_YES,
  UP,
  ata,
  createAta,
  createTouchMarketIx,
  depositLiquidityIx,
  fetchPmMarket,
  fetchTouchMarket,
  marketAuthorityPda,
  mintTo,
  recordTouchIx,
  resolveIx,
  safePriceUpdate,
  sendFail,
  setTime,
  setupEnv,
  swapIx,
  tokenBalance,
  touchMarketPda,
  writePriceUpdate,
} from "./harness/backstop";
import {
  DEFAULT_RISK,
  RiskParams,
  abandonPayoutIx,
  allocateIx,
  collectPayoutIx,
  endEpochIx,
  fetchPayoutLedger,
  fetchRisk,
  initVaultIx,
  payoutAuthorityPda,
  payoutIx,
  setRiskParamsIx,
  settleIx,
  shareMintPda,
  shareSupply,
  startEpochIx,
  vaultDepositIx,
  vaultUsdc,
  vaultWithdrawIx,
} from "./harness/vault";

const CU = ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 });
const USDC = 1_000_000n;
const END_TS = START_TS + 86_400n;
const BARRIER = 14_250_000_000n; // 142.50
const DAY = 86_400n;

const expectErr = (logs: string, name: string) => expect(logs).toMatch(new RegExp(`Error Code: ${name}\\b`));

interface PEnv extends Env {
  vaultUsdc: PublicKey;
}

function setupVault(risk: RiskParams = DEFAULT_RISK): PEnv {
  const env = setupEnv();
  send(env.svm, [initVaultIx({ admin: env.admin.publicKey, usdc: env.usdc }), setRiskParamsIx(env.admin.publicKey, risk)], env.admin);
  return { ...env, vaultUsdc: vaultUsdc(env.usdc) };
}

function wallet(env: Env, usdc: bigint) {
  const kp = fundedKeypair(env.svm);
  const usdcAta = createAta(env.svm, kp, env.usdc, kp.publicKey);
  if (usdc > 0n) mintTo(env.svm, env.admin, env.usdc, usdcAta, usdc);
  return { kp, usdc: usdcAta, shares: ata(shareMintPda(), kp.publicKey) };
}
type Wallet = ReturnType<typeof wallet>;

const deposit = (env: Env, w: Wallet, amount: bigint) =>
  send(env.svm, [vaultDepositIx({ user: w.kp.publicKey, usdc: env.usdc, userUsdc: w.usdc, amount })], w.kp);
const withdrawIx = (env: Env, w: Wallet, shares: bigint) =>
  vaultWithdrawIx({ user: w.kp.publicKey, usdc: env.usdc, userUsdc: w.usdc, shares });

function createMarket(env: Env, marketId: bigint, endTs = END_TS) {
  send(
    env.svm,
    [
      createTouchMarketIx({
        keeper: env.keeper.publicKey,
        collateralMint: env.usdc,
        marketId,
        feedId: SOL_FEED,
        direction: DOWN,
        barrierE8: BARRIER,
        endTs,
        initialPriceBps: 3416,
        name: `SOL<=142.50 #${marketId}`,
        priceUpdate: safePriceUpdate(env.svm, SOL_FEED, DOWN, BARRIER),
      }),
    ],
    env.keeper,
  );
  const pmMarket = pmMarketAccounts(marketId).market;
  return { pmMarket, touchMarket: touchMarketPda(pmMarket) };
}

/** Liquidity straight from an outside LP wallet (no vault allocation). */
function seedLiquidity(env: Env, marketId: bigint, amount: bigint) {
  const lp = wallet(env, amount);
  send(env.svm, [CU, depositLiquidityIx({ signer: lp.kp.publicKey, marketId, collateralMint: env.usdc, userCollateral: lp.usdc, amount })], lp.kp);
}

/** A trader buys YES with `usdcIn`. */
function buyYes(env: Env, marketId: bigint, usdcIn: bigint) {
  const a = pmMarketAccounts(marketId);
  const t = wallet(env, usdcIn);
  const yes = createAta(env.svm, t.kp, a.yesMint, t.kp.publicKey);
  const no = createAta(env.svm, t.kp, a.noMint, t.kp.publicKey);
  const daoUsdc = createAta(env.svm, t.kp, env.usdc, PROTOCOL_DAO);
  send(
    env.svm,
    [
      CU,
      swapIx({
        signer: t.kp.publicKey,
        marketId,
        collateralMint: env.usdc,
        userCollateral: t.usdc,
        userYes: yes,
        userNo: no,
        daoUsdc,
        creatorUsdc: ata(env.usdc, marketAuthorityPda()),
        direction: SWAP_USDC_TO_YES,
        amountIn: usdcIn,
        minOutput: 1n,
      }),
    ],
    t.kp,
  );
  return { ...t, yes, no, yesAmount: tokenBalance(env.svm, yes) };
}
type Trader = ReturnType<typeof buyYes>;

function touch(env: Env, touchMarket: PublicKey) {
  const now = env.svm.getClock().unixTimestamp;
  const pu = writePriceUpdate(env.svm, { feedId: SOL_FEED, price: BARRIER - 1n, publishTime: now });
  send(env.svm, [recordTouchIx({ touchMarket, priceUpdate: pu })], fundedKeypair(env.svm));
}

/** `payout` of `holder`'s YES with `caller` as the signer. */
const payout = (env: Env, caller: Keypair, holder: Trader, marketId: bigint, amount: bigint) => [
  CU,
  holderPayoutIx(env, caller.publicKey, holder.kp.publicKey, holder.yes, marketId, amount),
];
const holderPayoutIx = (env: Env, caller: PublicKey, holder: PublicKey, holderYes: PublicKey, marketId: bigint, amount: bigint) =>
  payoutIx({ caller, holder, holderYes, usdc: env.usdc, marketId, amount });

const approve = (env: Env, t: Trader, amount: bigint) =>
  send(env.svm, [createApproveInstruction(t.yes, payoutAuthorityPda(), t.kp.publicKey, amount)], t.kp);

/** Vault value the share math uses: liquid USDC + outstanding payouts. */
const vaultValue = (env: PEnv) => tokenBalance(env.svm, env.vaultUsdc) + fetchRisk(env.svm).payoutsOutstanding;
/** Share price scaled by 1e12 so equality checks are exact enough. */
const sharePrice = (env: PEnv) => (vaultValue(env) * 1_000_000_000_000n) / shareSupply(env.svm);

function resolveAfterExpiry(env: Env, pmMarket: PublicKey) {
  setTime(env.svm, END_TS);
  send(env.svm, [resolveIx({ pmMarket })], fundedKeypair(env.svm));
}

describe("payout at the touch", () => {
  it("pays a signing holder and a delegated holder (keeper as caller); USDC lands with the holder, never the caller", () => {
    const env = setupVault();
    const { svm } = env;
    deposit(env, wallet(env, 1_000n * USDC), 1_000n * USDC);
    const marketId = 1n;
    const { pmMarket, touchMarket } = createMarket(env, marketId);
    seedLiquidity(env, marketId, 200n * USDC);
    const alice = buyYes(env, marketId, 20n * USDC);
    const bob = buyYes(env, marketId, 10n * USDC);
    expect(alice.yesAmount).toBeGreaterThan(20n * USDC);

    // Before the touch nothing can be paid.
    expectErr(sendFail(svm, payout(env, alice.kp, alice, marketId, USDC), alice.kp), "NotTouched");
    touch(env, touchMarket);
    expect(fetchTouchMarket(svm, touchMarket).touched).toBe(true);

    // 1. Holder signature.
    const half = alice.yesAmount / 2n;
    const aliceUsdc = tokenBalance(svm, alice.usdc);
    const vaultBefore = tokenBalance(svm, env.vaultUsdc);
    const r1 = send(svm, payout(env, alice.kp, alice, marketId, half), alice.kp);
    expect(tokenBalance(svm, alice.usdc)).toBe(aliceUsdc + half);
    expect(tokenBalance(svm, alice.yes)).toBe(alice.yesAmount - half);
    const payoutYes = ata(pmMarketAccounts(marketId).yesMint, payoutAuthorityPda());
    expect(tokenBalance(svm, payoutYes)).toBe(half);
    expect(tokenBalance(svm, env.vaultUsdc)).toBe(vaultBefore - half);
    console.log(`payout (holder signs, creates ledger + payout YES ATA): ${r1.computeUnitsConsumed()} CU`);

    // 2. Delegation: a third party (the keeper) triggers it, Bob does not sign.
    const keeperUsdc = createAta(svm, env.keeper, env.usdc, env.keeper.publicKey);
    expectErr(sendFail(svm, payout(env, env.keeper, bob, marketId, bob.yesAmount), env.keeper), "PayoutNotAuthorized");
    approve(env, bob, bob.yesAmount - 1n);
    expectErr(sendFail(svm, payout(env, env.keeper, bob, marketId, bob.yesAmount), env.keeper), "PayoutNotAuthorized");
    approve(env, bob, bob.yesAmount);
    const bobUsdc = tokenBalance(svm, bob.usdc);
    const r2 = send(svm, payout(env, env.keeper, bob, marketId, bob.yesAmount), env.keeper);
    expect(tokenBalance(svm, bob.usdc)).toBe(bobUsdc + bob.yesAmount);
    expect(tokenBalance(svm, keeperUsdc)).toBe(0n);
    expect(tokenBalance(svm, bob.yes)).toBe(0n);
    console.log(`payout (delegated, keeper calls, accounts exist): ${r2.computeUnitsConsumed()} CU`);

    // The holder account must be the YES account's owner; a caller cannot redirect the USDC.
    const thief = fundedKeypair(svm);
    approve(env, alice, alice.yesAmount - half);
    expectErr(
      sendFail(svm, [CU, holderPayoutIx(env, thief.publicKey, thief.publicKey, alice.yes, marketId, USDC)], thief),
      "InvalidHolder",
    );

    const ledger = fetchPayoutLedger(svm, pmMarket)!;
    expect(ledger.yesBought).toBe(half + bob.yesAmount);
    expect(ledger.usdcPaid).toBe(half + bob.yesAmount);
    expect(ledger.collected).toBe(false);
    const risk = fetchRisk(svm);
    expect(risk.payoutsOutstanding).toBe(half + bob.yesAmount);
    expect(risk.totalPayouts).toBe(half + bob.yesAmount);
  });

  it("creates the holder's USDC ATA when it is missing (caller pays)", () => {
    const env = setupVault();
    const { svm } = env;
    deposit(env, wallet(env, 100n * USDC), 100n * USDC);
    const { touchMarket } = createMarket(env, 1n);
    seedLiquidity(env, 1n, 100n * USDC);
    const t = buyYes(env, 1n, 5n * USDC);
    // Move the trader's YES to a fresh owner that has no USDC ATA.
    const fresh = fundedKeypair(svm);
    const freshYes = createAta(svm, fresh, pmMarketAccounts(1n).yesMint, fresh.publicKey);
    send(svm, [createTransferInstruction(t.yes, freshYes, t.kp.publicKey, t.yesAmount)], t.kp);
    send(svm, [createApproveInstruction(freshYes, payoutAuthorityPda(), fresh.publicKey, t.yesAmount)], fresh);
    touch(env, touchMarket);
    expect(svm.getAccount(ata(env.usdc, fresh.publicKey))).toBeNull();
    const r = send(svm, [CU, holderPayoutIx(env, env.keeper.publicKey, fresh.publicKey, freshYes, 1n, t.yesAmount)], env.keeper);
    console.log(`payout (delegated, creates holder USDC ATA, ledger and payout YES ATA): ${r.computeUnitsConsumed()} CU`);
    expect(tokenBalance(svm, ata(env.usdc, fresh.publicKey))).toBe(t.yesAmount);
  });

  it("refuses a payout beyond the vault's liquid USDC, after resolution, and of zero", () => {
    const env = setupVault();
    const { svm } = env;
    deposit(env, wallet(env, 10n * USDC), 10n * USDC);
    const { pmMarket, touchMarket } = createMarket(env, 1n);
    seedLiquidity(env, 1n, 200n * USDC);
    const t = buyYes(env, 1n, 20n * USDC);
    expect(t.yesAmount).toBeGreaterThan(10n * USDC);
    touch(env, touchMarket);

    expectErr(sendFail(svm, payout(env, t.kp, t, 1n, 0n), t.kp), "ZeroAmount");
    // The vault holds 10 USDC: more is refused whole, never paid partially.
    expectErr(sendFail(svm, payout(env, t.kp, t, 1n, 10n * USDC + 1n), t.kp), "ReserveEmpty");
    send(svm, payout(env, t.kp, t, 1n, 10n * USDC), t.kp);
    expect(tokenBalance(svm, env.vaultUsdc)).toBe(0n);
    expectErr(sendFail(svm, payout(env, t.kp, t, 1n, 1n), t.kp), "ReserveEmpty");

    resolveAfterExpiry(env, pmMarket);
    mintTo(svm, env.admin, env.usdc, env.vaultUsdc, 10n * USDC);
    expectErr(sendFail(svm, payout(env, t.kp, t, 1n, USDC), t.kp), "AlreadyResolved");
  });

  it("keeps the share price through payout and collect; a depositor in between pays a fair price; withdrawals need liquid USDC", () => {
    const env = setupVault();
    const { svm } = env;
    const a = wallet(env, 100n * USDC);
    deposit(env, a, 100n * USDC); // 99 shares + 1 locked
    const marketId = 3n;
    const { pmMarket, touchMarket } = createMarket(env, marketId);
    seedLiquidity(env, marketId, 300n * USDC);
    const t = buyYes(env, marketId, 40n * USDC);
    touch(env, touchMarket);

    const p0 = sharePrice(env);
    const paid = 60n * USDC;
    send(svm, payout(env, t.kp, t, marketId, paid), t.kp);
    expect(tokenBalance(svm, env.vaultUsdc)).toBe(40n * USDC);
    expect(fetchRisk(svm).payoutsOutstanding).toBe(paid);
    expect(sharePrice(env)).toBe(p0);

    // Value is 100 (40 liquid + 60 owed by pm-AMM): A cannot take 99 out of 40 liquid.
    expectErr(sendFail(svm, [withdrawIx(env, a, 99n * USDC)], a.kp), "InsufficientLiquidity");

    // B enters between payout and collect at the full value, not the liquid one.
    const b = wallet(env, 50n * USDC);
    deposit(env, b, 50n * USDC);
    expect(tokenBalance(svm, b.shares)).toBe(50n * USDC); // 50 * 100 supply / 100 value
    expect(sharePrice(env)).toBe(p0);

    // Collect before resolution is refused; after it, the price does not move.
    const anyone = fundedKeypair(svm);
    expectErr(sendFail(svm, [CU, collectPayoutIx({ caller: anyone.publicKey, usdc: env.usdc, marketId })], anyone), "PmMarketNotResolved");
    resolveAfterExpiry(env, pmMarket);
    const lamportsBefore = svm.getBalance(anyone.publicKey)!;
    const rc = send(svm, [CU, collectPayoutIx({ caller: anyone.publicKey, usdc: env.usdc, marketId })], anyone);
    console.log(`collect_payout: ${rc.computeUnitsConsumed()} CU`);
    expect(tokenBalance(svm, env.vaultUsdc)).toBe(90n * USDC + paid);
    expect(fetchRisk(svm).payoutsOutstanding).toBe(0n);
    expect(fetchRisk(svm).totalCollected).toBe(paid);
    expect(fetchPayoutLedger(svm, pmMarket)!.collected).toBe(true);
    expect(sharePrice(env)).toBe(p0);
    // The caller paid for the NO account and got the closed accounts' rent back (net >= -fee).
    expect(svm.getBalance(anyone.publicKey)!).toBeGreaterThan(lamportsBefore - 10_000n);
    expect(svm.getBalance(payoutAuthorityPda()) ?? 0n).toBe(0n);
    expectErr(sendFail(svm, [CU, collectPayoutIx({ caller: anyone.publicKey, usdc: env.usdc, marketId })], anyone), "AlreadyCollected");

    // Both leave with what they put in (rounding is against them, by at most a raw unit).
    send(svm, [withdrawIx(env, b, 50n * USDC)], b.kp);
    send(svm, [withdrawIx(env, a, 99n * USDC)], a.kp);
    expect(tokenBalance(svm, b.usdc)).toBe(50n * USDC);
    expect(tokenBalance(svm, a.usdc)).toBe(99n * USDC);
  });

  it("works next to a vault allocation in the same market: settle and collect_payout do not touch each other's tokens", () => {
    for (const order of ["settle-first", "collect-first"] as const) {
      const env = setupVault();
      const { svm } = env;
      const a = wallet(env, 1_000n * USDC);
      deposit(env, a, 1_000n * USDC);
      send(svm, [startEpochIx({ keeper: env.keeper.publicKey, usdc: env.usdc })], env.keeper);
      const marketId = 4n;
      const { pmMarket, touchMarket } = createMarket(env, marketId);
      send(svm, [CU, allocateIx({ keeper: env.keeper.publicKey, usdc: env.usdc, marketId, amount: 200n * USDC })], env.keeper);
      const t = buyYes(env, marketId, 30n * USDC);
      touch(env, touchMarket);
      send(svm, payout(env, t.kp, t, marketId, t.yesAmount), t.kp);
      const p0 = sharePrice(env);
      resolveAfterExpiry(env, pmMarket);
      const anyone = fundedKeypair(svm);
      const collect = () => send(svm, [CU, collectPayoutIx({ caller: anyone.publicKey, usdc: env.usdc, marketId })], anyone);
      const settle = () => send(svm, [CU, settleIx({ usdc: env.usdc, marketId })], anyone);
      if (order === "settle-first") {
        settle();
        collect();
      } else {
        collect();
        expect(sharePrice(env)).toBe(p0);
        settle();
      }
      expect(fetchRisk(svm).payoutsOutstanding).toBe(0n);
      expect(fetchPayoutLedger(svm, pmMarket)!.collected).toBe(true);
      send(svm, [endEpochIx({ usdc: env.usdc })], anyone);
    }
  });

  it("keeps payout_fee_bps in the vault, which raises the share price", () => {
    const env = setupVault({ ...DEFAULT_RISK, payoutFeeBps: 100 });
    const { svm } = env;
    deposit(env, wallet(env, 100n * USDC), 100n * USDC);
    const { pmMarket, touchMarket } = createMarket(env, 1n);
    seedLiquidity(env, 1n, 200n * USDC);
    const t = buyYes(env, 1n, 20n * USDC);
    touch(env, touchMarket);
    const p0 = sharePrice(env);
    const before = tokenBalance(svm, t.usdc);
    send(svm, payout(env, t.kp, t, 1n, 10n * USDC), t.kp);
    expect(tokenBalance(svm, t.usdc)).toBe(before + 9_900_000n);
    const ledger = fetchPayoutLedger(svm, pmMarket)!;
    expect(ledger.fees).toBe(100_000n);
    expect(ledger.yesBought).toBe(10n * USDC);
    expect(fetchRisk(svm).totalPayoutFees).toBe(100_000n);
    expect(sharePrice(env)).toBeGreaterThan(p0);
  });
});

describe("abandon_payout", () => {
  it("is admin only, waits 7 days past end_ts, refuses a YES resolution, then writes the payout off", () => {
    const env = setupVault();
    const { svm } = env;
    deposit(env, wallet(env, 100n * USDC), 100n * USDC);
    const stuck = createMarket(env, 1n);
    const fine = createMarket(env, 2n);
    seedLiquidity(env, 1n, 100n * USDC);
    seedLiquidity(env, 2n, 100n * USDC);
    const t1 = buyYes(env, 1n, 5n * USDC);
    const t2 = buyYes(env, 2n, 5n * USDC);
    touch(env, stuck.touchMarket);
    touch(env, fine.touchMarket);
    send(svm, payout(env, t1.kp, t1, 1n, t1.yesAmount), t1.kp);
    send(svm, payout(env, t2.kp, t2, 2n, t2.yesAmount), t2.kp);
    expect(fetchRisk(svm).payoutsOutstanding).toBe(t1.yesAmount + t2.yesAmount);

    expectErr(sendFail(svm, [abandonPayoutIx({ admin: env.keeper.publicKey, marketId: 1n })], env.keeper), "NotAdmin");
    expectErr(sendFail(svm, [abandonPayoutIx({ admin: env.admin.publicKey, marketId: 1n })], env.admin), "AbandonTooEarly");

    // Market 2 resolves normally: it must be collected, not written off.
    resolveAfterExpiry(env, fine.pmMarket);
    expectErr(sendFail(svm, [abandonPayoutIx({ admin: env.admin.publicKey, marketId: 2n })], env.admin), "MarketResolvedUseCollect");

    // Market 1 is never resolved (as if pm-AMM broke). A week after end_ts it can be written off.
    setTime(svm, END_TS + 7n * DAY - 1n);
    expectErr(sendFail(svm, [abandonPayoutIx({ admin: env.admin.publicKey, marketId: 1n })], env.admin), "AbandonTooEarly");
    setTime(svm, END_TS + 7n * DAY);
    send(svm, [abandonPayoutIx({ admin: env.admin.publicKey, marketId: 1n })], env.admin);
    expect(fetchRisk(svm).payoutsOutstanding).toBe(t2.yesAmount);
    expect(fetchPayoutLedger(svm, stuck.pmMarket)!.collected).toBe(true);
    expectErr(sendFail(svm, [abandonPayoutIx({ admin: env.admin.publicKey, marketId: 1n })], env.admin), "AlreadyCollected");
    expect(fetchPmMarket(svm, stuck.pmMarket).resolved).toBe(false);
  });
});

describe("vault risk limits", () => {
  it("set_risk_params is admin only and range checked; vault instructions need it", () => {
    const env = setupEnv();
    const { svm } = env;
    send(svm, [initVaultIx({ admin: env.admin.publicKey, usdc: env.usdc })], env.admin);
    const a = wallet(env, 100n * USDC);
    // Before the admin creates RiskState, deposits cannot price shares.
    expect(sendFail(svm, [vaultDepositIx({ user: a.kp.publicKey, usdc: env.usdc, userUsdc: a.usdc, amount: 10n * USDC })], a.kp)).toMatch(
      /AccountNotInitialized/,
    );
    expectErr(sendFail(svm, [setRiskParamsIx(a.kp.publicKey, DEFAULT_RISK)], a.kp), "NotAdmin");
    for (const bad of [
      { ...DEFAULT_RISK, reserveBps: 10_001 },
      { ...DEFAULT_RISK, maxAllocationBps: 0 },
      { ...DEFAULT_RISK, maxAllocationBps: 10_001 },
      { ...DEFAULT_RISK, payoutFeeBps: 101 },
    ]) {
      expectErr(sendFail(svm, [setRiskParamsIx(env.admin.publicKey, bad)], env.admin), "InvalidRiskParams");
    }
    send(svm, [setRiskParamsIx(env.admin.publicKey, DEFAULT_RISK)], env.admin);
    expect(fetchRisk(svm)).toMatchObject({ reserveBps: 3000, maxAllocationBps: 2000, depositCap: 0n, payoutFeeBps: 0, payoutsOutstanding: 0n });
    // Updating keeps the books.
    send(svm, [setRiskParamsIx(env.admin.publicKey, { ...DEFAULT_RISK, payoutFeeBps: 50, depositCap: 5n * USDC })], env.admin);
    expect(fetchRisk(svm)).toMatchObject({ payoutFeeBps: 50, depositCap: 5n * USDC });
  });

  it("deposit respects deposit_cap (0 = no cap)", () => {
    const env = setupVault({ ...DEFAULT_RISK, depositCap: 150n * USDC });
    const a = wallet(env, 1_000n * USDC);
    deposit(env, a, 100n * USDC);
    expectErr(
      sendFail(env.svm, [vaultDepositIx({ user: a.kp.publicKey, usdc: env.usdc, userUsdc: a.usdc, amount: 50n * USDC + 1n })], a.kp),
      "DepositCapExceeded",
    );
    deposit(env, a, 50n * USDC);
    send(env.svm, [setRiskParamsIx(env.admin.publicKey, DEFAULT_RISK)], env.admin);
    deposit(env, a, 500n * USDC);
  });

  it("allocate keeps reserve_bps of vault value liquid and caps one allocation at max_allocation_bps", () => {
    const env = setupVault(); // 30% reserve, 20% per allocation
    const { svm } = env;
    deposit(env, wallet(env, 1_000n * USDC), 1_000n * USDC);
    send(svm, [startEpochIx({ keeper: env.keeper.publicKey, usdc: env.usdc })], env.keeper);
    for (const id of [1n, 2n, 3n, 4n, 5n]) createMarket(env, id);
    const alloc = (id: bigint, amount: bigint) => [CU, allocateIx({ keeper: env.keeper.publicKey, usdc: env.usdc, marketId: id, amount })];

    expectErr(sendFail(svm, alloc(1n, 200n * USDC + 1n), env.keeper), "AllocationTooLarge");
    send(svm, alloc(1n, 200n * USDC), env.keeper);
    expect(fetchRisk(svm)).toMatchObject({ snapshotSet: true, valueEpoch: 0n, epochValue: 1_000n * USDC });
    send(svm, alloc(2n, 200n * USDC), env.keeper);
    send(svm, alloc(3n, 200n * USDC), env.keeper);
    // 400 liquid left; another 200 would leave 200 < 300.
    expectErr(sendFail(svm, alloc(4n, 200n * USDC), env.keeper), "ReserveTooLow");
    send(svm, alloc(4n, 100n * USDC), env.keeper);
    expectErr(sendFail(svm, alloc(5n, 1n), env.keeper), "ReserveTooLow");
    expect(tokenBalance(svm, env.vaultUsdc)).toBe(300n * USDC);
  });
});

describe("create_touch_market guards", () => {
  it("rejects a crossed barrier, a stale, wrong-feed, partial or foreign price, and end_ts past 30 days", () => {
    const env = setupEnv();
    const { svm } = env;
    const now = svm.getClock().unixTimestamp;
    let id = 1n;
    const create = (p: { direction?: number; endTs?: bigint; priceUpdate: PublicKey }) =>
      createTouchMarketIx({
        keeper: env.keeper.publicKey,
        collateralMint: env.usdc,
        marketId: id++,
        feedId: SOL_FEED,
        direction: p.direction ?? DOWN,
        barrierE8: BARRIER,
        endTs: p.endTs ?? END_TS,
        initialPriceBps: 3416,
        name: "x",
        priceUpdate: p.priceUpdate,
      });
    const price = (price: bigint, extra: Partial<Parameters<typeof writePriceUpdate>[1]> = {}) =>
      writePriceUpdate(svm, { feedId: SOL_FEED, price, publishTime: now, ...extra });

    // Down: price at or below the barrier is already a touch. Up: at or above.
    expectErr(sendFail(svm, [create({ priceUpdate: price(BARRIER) })], env.keeper), "BarrierAlreadyCrossed");
    expectErr(sendFail(svm, [create({ priceUpdate: price(BARRIER - 1n) })], env.keeper), "BarrierAlreadyCrossed");
    expectErr(sendFail(svm, [create({ direction: UP, priceUpdate: price(BARRIER) })], env.keeper), "BarrierAlreadyCrossed");
    expectErr(sendFail(svm, [create({ priceUpdate: price(BARRIER + 1n, { publishTime: now - 121n }) })], env.keeper), "StalePrice");
    expectErr(sendFail(svm, [create({ priceUpdate: price(BARRIER + 1n, { feedId: BTC_FEED }) })], env.keeper), "FeedMismatch");
    expectErr(sendFail(svm, [create({ priceUpdate: price(BARRIER + 1n, { verification: { partial: 5 } }) })], env.keeper), "PriceNotFullyVerified");
    expectErr(sendFail(svm, [create({ priceUpdate: price(BARRIER + 1n, { owner: env.admin.publicKey }) })], env.keeper), "InvalidPriceOwner");
    expectErr(
      sendFail(svm, [create({ priceUpdate: price(BARRIER + 1n), endTs: now + 30n * DAY + 1n })], env.keeper),
      "EndTsTooFar",
    );
    // UP02: the barrier must sit outside the confidence band too. A wide band in a fast move
    // means the true price may already be through the barrier.
    const CONF = 1_000_000n;
    expectErr(sendFail(svm, [create({ priceUpdate: price(BARRIER + CONF, { conf: CONF }) })], env.keeper), "BarrierWithinConfidence");
    expectErr(sendFail(svm, [create({ direction: UP, priceUpdate: price(BARRIER - CONF, { conf: CONF }) })], env.keeper), "BarrierWithinConfidence");
    expectErr(sendFail(svm, [create({ priceUpdate: price(BARRIER + 1n, { conf: BARRIER * 2n }) })], env.keeper), "BarrierWithinConfidence");
    // At the limits it works: 120 s old, end exactly 30 days out, Up below the barrier, band
    // just clear of the barrier.
    send(svm, [create({ priceUpdate: price(BARRIER + 1n, { publishTime: now - 120n, conf: 0n }), endTs: now + 30n * DAY })], env.keeper);
    send(svm, [create({ direction: UP, priceUpdate: price(BARRIER - 1n, { conf: 0n }) })], env.keeper);
    send(svm, [create({ priceUpdate: price(BARRIER + CONF + 1n, { conf: CONF }) })], env.keeper);
  });

  // ---- UP02 attacker review -------------------------------------------------
  /** Copy of `ix` with every occurrence of `from` replaced by `to` (keeps signer/writable flags). */
  const swapKey = (ix: TransactionInstruction, from: PublicKey, to: PublicKey): TransactionInstruction => ({
    ...ix,
    keys: ix.keys.map((k) => (k.pubkey.equals(from) ? { ...k, pubkey: to } : k)),
  });
  const anyErr = (logs: string, names: string[]) => expect(logs).toMatch(new RegExp(`Error Code: (${names.join("|")})\\b`));

  it("UP02: refuses another market's YES, a mismatched TouchMarket, and fake payout or vault accounts", () => {
    const env = setupVault();
    const { svm } = env;
    deposit(env, wallet(env, 1_000n * USDC), 1_000n * USDC);
    const touched = createMarket(env, 1n);
    const quiet = createMarket(env, 2n);
    seedLiquidity(env, 1n, 200n * USDC);
    seedLiquidity(env, 2n, 200n * USDC);
    const t = buyYes(env, 2n, 10n * USDC); // holds YES of the untouched market
    touch(env, touched.touchMarket);
    const m1 = pmMarketAccounts(1n);
    const m2 = pmMarketAccounts(2n);
    const pa = payoutAuthorityPda();
    const before = tokenBalance(svm, env.vaultUsdc);
    const base = holderPayoutIx(env, t.kp.publicKey, t.kp.publicKey, t.yes, 1n, USDC);

    // 1. Market 2's YES against touched market 1: the YES account's mint must be market 1's.
    anyErr(sendFail(svm, [CU, base], t.kp), ["ConstraintTokenMint"]);
    // 2. ...and also claiming market 2's mint for market 1: pm-AMM's market names its own YES mint.
    let ix = swapKey(swapKey(base, m1.yesMint, m2.yesMint), ata(m1.yesMint, pa), ata(m2.yesMint, pa));
    anyErr(sendFail(svm, [CU, ix], t.kp), ["InvalidPmAccount"]);
    // 3. Market 1's TouchMarket (touched) with market 2's pm-AMM market: seeds and address differ.
    ix = holderPayoutIx(env, t.kp.publicKey, t.kp.publicKey, t.yes, 2n, USDC);
    ix = swapKey(ix, quiet.touchMarket, touched.touchMarket);
    anyErr(sendFail(svm, [CU, ix], t.kp), ["ConstraintSeeds", "WrongPmMarket"]);
    // 4. A copy of the touched TouchMarket at an address the attacker controls.
    const fake = Keypair.generate().publicKey;
    const real = svm.getAccount(touched.touchMarket)!;
    svm.setAccount(fake, { ...real, owner: t.kp.publicKey });
    ix = swapKey(holderPayoutIx(env, t.kp.publicKey, t.kp.publicKey, t.yes, 2n, USDC), quiet.touchMarket, fake);
    anyErr(sendFail(svm, [CU, ix], t.kp), ["AccountOwnedByWrongProgram", "ConstraintSeeds"]);
    // 5. The untouched market itself.
    anyErr(sendFail(svm, payout(env, t.kp, t, 2n, USDC), t.kp), ["NotTouched"]);
    // 6. The holder's own YES account posing as the vault's payout YES, and a fake vault USDC.
    const own = buyYes(env, 1n, 5n * USDC);
    const ownIx = holderPayoutIx(env, own.kp.publicKey, own.kp.publicKey, own.yes, 1n, USDC);
    anyErr(sendFail(svm, [CU, swapKey(ownIx, ata(m1.yesMint, pa), own.yes)], own.kp), ["ConstraintAssociated", "ConstraintTokenOwner"]);
    anyErr(sendFail(svm, [CU, swapKey(ownIx, env.vaultUsdc, own.usdc)], own.kp), ["ConstraintAddress", "ConstraintDuplicateMutableAccount"]);
    // 7. The vault's own PDAs as the holder.
    anyErr(sendFail(svm, [CU, holderPayoutIx(env, own.kp.publicKey, pa, ata(m1.yesMint, pa), 1n, 1n)], own.kp), ["InvalidHolder", "AccountNotInitialized"]);

    expect(tokenBalance(svm, env.vaultUsdc)).toBe(before);
    // The honest version still works.
    send(svm, payout(env, own.kp, own, 1n, own.yesAmount), own.kp);
    expect(tokenBalance(svm, env.vaultUsdc)).toBe(before - own.yesAmount);
  });

  it("UP02: buy-YES-after-touch and payout loops never lower vault value, and collect returns every unit", () => {
    const env = setupVault();
    const { svm } = env;
    deposit(env, wallet(env, 1_000n * USDC), 1_000n * USDC);
    const { pmMarket, touchMarket } = createMarket(env, 1n);
    seedLiquidity(env, 1n, 200n * USDC);
    touch(env, touchMarket);
    const value0 = vaultValue(env);
    const price0 = sharePrice(env);
    let paid = 0n;
    for (let i = 0; i < 4; i++) {
      // The pool still trades after the touch; an arbitrageur buys YES and sells it to the vault.
      const t = buyYes(env, 1n, 20n * USDC);
      send(svm, payout(env, t.kp, t, 1n, t.yesAmount), t.kp);
      paid += t.yesAmount;
      expect(vaultValue(env)).toBe(value0);
      expect(sharePrice(env)).toBe(price0);
    }
    expect(fetchRisk(svm).payoutsOutstanding).toBe(paid);
    resolveAfterExpiry(env, pmMarket);
    const anyone = fundedKeypair(svm);
    send(svm, [CU, collectPayoutIx({ caller: anyone.publicKey, usdc: env.usdc, marketId: 1n })], anyone);
    expect(fetchRisk(svm).payoutsOutstanding).toBe(0n);
    expect(tokenBalance(svm, env.vaultUsdc)).toBe(value0);
  });
});
