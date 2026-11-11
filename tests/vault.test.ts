// WP04: underwriter vault module. Numbering follows the "Tests" list in docs/wp/WP04.
import { describe, expect, it } from "vitest";
import { ComputeBudgetProgram, Keypair, PublicKey } from "@solana/web3.js";
import { createTransferInstruction } from "@solana/spl-token";
import { START_TS, fundedKeypair, initializeMarketIx, pmMarketAccounts, send } from "./harness";
import {
  DOWN,
  Env,
  GRACE_SECS,
  PROTOCOL_DAO,
  SOL_FEED,
  SWAP_USDC_TO_YES,
  ata,
  claimWinningsIx,
  createAta,
  createTouchMarketIx,
  fetchConfig,
  fetchPmMarket,
  marketAuthorityPda,
  mintTo,
  recordTouchIx,
  resolveIx,
  sendFail,
  setTime,
  setupEnv,
  swapIx,
  sweepFeesIx,
  tokenBalance,
  touchMarketPda,
  writePriceUpdate,
  safePriceUpdate,
} from "./harness/backstop";
import {
  allocateIx,
  endEpochIx,
  fetchAllocation,
  fetchVault,
  initVaultIx,
  lockedShares,
  settleIx,
  shareMintPda,
  shareSupply,
  startEpochIx,
  vaultAuthorityPda,
  vaultDepositIx,
  vaultUsdc,
  vaultWithdrawIx,
  OPEN_RISK,
  setRiskParamsIx,
} from "./harness/vault";

const CU = ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 });
const END_TS = START_TS + 3600n;
const USDC = 1_000_000n;
const BARRIER = 14_250_000_000n; // 142.50

const expectErr = (logs: string, name: string) => expect(logs).toMatch(new RegExp(`Error Code: ${name}\\b`));

interface VEnv extends Env {
  vaultUsdc: PublicKey;
}

function setupVault(): VEnv {
  const env = setupEnv();
  send(env.svm, [initVaultIx({ admin: env.admin.publicKey, usdc: env.usdc }), setRiskParamsIx(env.admin.publicKey, OPEN_RISK)], env.admin);
  return { ...env, vaultUsdc: vaultUsdc(env.usdc) };
}

/** A funded wallet with a USDC account holding `usdc` raw units. */
function wallet(env: Env, usdc: bigint) {
  const kp = fundedKeypair(env.svm);
  const usdcAta = createAta(env.svm, kp, env.usdc, kp.publicKey);
  if (usdc > 0n) mintTo(env.svm, env.admin, env.usdc, usdcAta, usdc);
  return { kp, usdc: usdcAta, shares: ata(shareMintPda(), kp.publicKey) };
}
type Wallet = ReturnType<typeof wallet>;

const deposit = (env: Env, w: Wallet, amount: bigint) =>
  send(env.svm, [vaultDepositIx({ user: w.kp.publicKey, usdc: env.usdc, userUsdc: w.usdc, amount })], w.kp);
const withdraw = (env: Env, w: Wallet, shares: bigint) =>
  send(env.svm, [vaultWithdrawIx({ user: w.kp.publicKey, usdc: env.usdc, userUsdc: w.usdc, shares })], w.kp);

function createMarket(env: Env, marketId: bigint) {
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
        endTs: END_TS,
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

const allocate = (env: Env, marketId: bigint, amount: bigint) =>
  send(env.svm, [CU, allocateIx({ keeper: env.keeper.publicKey, usdc: env.usdc, marketId, amount })], env.keeper);

/** Trader buys YES with `usdcIn`; returns the trader's accounts and YES received. */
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

const settle = (env: Env, marketId: bigint, payer: Keypair) => send(env.svm, [CU, settleIx({ usdc: env.usdc, marketId })], payer);

describe("init_vault", () => {
  it("creates the vault, share mint and lock account and points fee_destination at the vault", () => {
    const env = setupEnv();
    // Admin only.
    const other = fundedKeypair(env.svm);
    expectErr(sendFail(env.svm, [initVaultIx({ admin: other.publicKey, usdc: env.usdc })], other), "NotAdmin");
    send(env.svm, [initVaultIx({ admin: env.admin.publicKey, usdc: env.usdc })], env.admin);
    const vUsdc = vaultUsdc(env.usdc);
    const v = fetchVault(env.svm);
    expect(v.state).toBe(0);
    expect(v.epoch).toBe(0n);
    expect(v.activeAllocations).toBe(0);
    expect(v.shareMint.equals(shareMintPda())).toBe(true);
    expect(v.usdcAccount.equals(vUsdc)).toBe(true);
    expect(fetchConfig(env.svm).feeDestination.equals(vUsdc)).toBe(true);
    expect(env.svm.getAccount(lockedShares())).not.toBeNull();
    // Only once.
    expect(() => send(env.svm, [initVaultIx({ admin: env.admin.publicKey, usdc: env.usdc })], env.admin)).toThrow();
  });
});

describe("deposits and withdrawals", () => {
  it("1. first deposit locks 1 USDC of shares; a second depositor gets proportional shares", () => {
    const env = setupVault();
    const a = wallet(env, 100n * USDC);
    const b = wallet(env, 100n * USDC);
    expectErr(sendFail(env.svm, [vaultDepositIx({ user: a.kp.publicKey, usdc: env.usdc, userUsdc: a.usdc, amount: 10n * USDC - 1n })], a.kp), "FirstDepositTooSmall");

    deposit(env, a, 10n * USDC);
    expect(tokenBalance(env.svm, a.shares)).toBe(9n * USDC);
    expect(tokenBalance(env.svm, lockedShares())).toBe(1n * USDC);
    expect(shareSupply(env.svm)).toBe(10n * USDC);

    // 5 USDC of fees arrive: 15 USDC backs 10 shares, so 30 USDC buys 20 shares.
    mintTo(env.svm, env.admin, env.usdc, env.vaultUsdc, 5n * USDC);
    deposit(env, b, 30n * USDC);
    expect(tokenBalance(env.svm, b.shares)).toBe(20n * USDC);
    expect(tokenBalance(env.svm, lockedShares())).toBe(1n * USDC);

    // Rounds against the user: 1 raw unit at a share price of 1.5 buys 0 shares.
    expectErr(sendFail(env.svm, [vaultDepositIx({ user: b.kp.publicKey, usdc: env.usdc, userUsdc: b.usdc, amount: 1n })], b.kp), "ZeroShares");

    // Withdraw pays pro rata: 20 of 30 shares over 45 USDC = 30 USDC.
    withdraw(env, b, 20n * USDC);
    expect(tokenBalance(env.svm, b.usdc)).toBe(100n * USDC);
    withdraw(env, a, 9n * USDC);
    expect(tokenBalance(env.svm, a.usdc)).toBe(90n * USDC + 13_500_000n); // 9 shares * 1.5
    // Only the locked shares remain and nobody can redeem them.
    expect(shareSupply(env.svm)).toBe(1n * USDC);
    expect(tokenBalance(env.svm, env.vaultUsdc)).toBe(1_500_000n);
  });

  it("2. deposit and withdraw fail while Live; start_epoch is keeper only", () => {
    const env = setupVault();
    const a = wallet(env, 100n * USDC);
    deposit(env, a, 50n * USDC);
    expectErr(sendFail(env.svm, [startEpochIx({ keeper: a.kp.publicKey, usdc: env.usdc })], a.kp), "NotKeeper");
    expectErr(sendFail(env.svm, [endEpochIx({ usdc: env.usdc })], a.kp), "VaultNotLive");
    send(env.svm, [startEpochIx({ keeper: env.keeper.publicKey, usdc: env.usdc })], env.keeper);
    expect(fetchVault(env.svm).state).toBe(1);
    expectErr(sendFail(env.svm, [startEpochIx({ keeper: env.keeper.publicKey, usdc: env.usdc })], env.keeper), "VaultNotOpen");
    expectErr(sendFail(env.svm, [vaultDepositIx({ user: a.kp.publicKey, usdc: env.usdc, userUsdc: a.usdc, amount: 10n * USDC })], a.kp), "VaultNotOpen");
    expectErr(sendFail(env.svm, [vaultWithdrawIx({ user: a.kp.publicKey, usdc: env.usdc, userUsdc: a.usdc, shares: 1n * USDC })], a.kp), "VaultNotOpen");
    // With no allocations the epoch can end, and then both work again.
    send(env.svm, [endEpochIx({ usdc: env.usdc })], a.kp);
    expect(fetchVault(env.svm).epoch).toBe(1n);
    withdraw(env, a, 1n * USDC);
    deposit(env, a, 1n * USDC);
  });
});

/** Two underwriters, one market, one trader. Returns what the assertions need. */
function runEpoch(outcome: "yes" | "no") {
  const env = setupVault();
  const { svm } = env;
  const a = wallet(env, 100n * USDC);
  const b = wallet(env, 50n * USDC);
  deposit(env, a, 100n * USDC); // 99 shares + 1 locked
  deposit(env, b, 50n * USDC); // 50 shares
  send(svm, [startEpochIx({ keeper: env.keeper.publicKey, usdc: env.usdc })], env.keeper);

  const marketId = 7n;
  const { pmMarket, touchMarket } = createMarket(env, marketId);
  const allocateAmount = 100n * USDC;
  allocate(env, marketId, allocateAmount);
  const alloc = fetchAllocation(svm, pmMarket)!;
  expect(alloc.amount).toBe(allocateAmount);
  expect(alloc.settled).toBe(false);
  expect(fetchVault(svm).activeAllocations).toBe(1);
  expect(tokenBalance(svm, env.vaultUsdc)).toBe(50n * USDC);

  const trader = buyYes(env, marketId, 20n * USDC);
  const fee = tokenBalance(svm, ata(env.usdc, marketAuthorityPda()));
  expect(fee).toBe(200_000n); // half of 2% of 20 USDC

  const anyone = fundedKeypair(svm);
  // Settling before resolution fails.
  expectErr(sendFail(svm, [CU, settleIx({ usdc: env.usdc, marketId })], anyone), "PmMarketNotResolved");

  if (outcome === "yes") {
    setTime(svm, START_TS + 100n);
    send(svm, [recordTouchIx({ touchMarket, priceUpdate: writePriceUpdate(svm, { feedId: SOL_FEED, price: 14_000_000_000n, publishTime: START_TS + 100n }) })], anyone);
    setTime(svm, END_TS);
  } else {
    setTime(svm, END_TS + GRACE_SECS);
  }
  send(svm, [resolveIx({ pmMarket })], anyone);
  expect(fetchPmMarket(svm, pmMarket).winningSide).toBe(outcome === "yes" ? 1 : 2);

  const pmVault = pmMarketAccounts(marketId).vault;
  const pmVaultBefore = tokenBalance(svm, pmVault);
  const vaultBefore = tokenBalance(svm, env.vaultUsdc);
  settle(env, marketId, anyone); // permissionless
  const paidBack = tokenBalance(svm, env.vaultUsdc) - vaultBefore;
  // Everything the vault received came out of the pm-AMM pool.
  expect(pmVaultBefore - tokenBalance(svm, pmVault)).toBe(paidBack);
  expect(fetchAllocation(svm, pmMarket)!.settled).toBe(true);
  expect(fetchVault(svm).activeAllocations).toBe(0);
  // The vault's YES/NO accounts were emptied (and closed by pm-AMM).
  const auth = vaultAuthorityPda();
  const m = pmMarketAccounts(marketId);
  expect(tokenBalance(svm, ata(m.yesMint, auth))).toBe(0n);
  expect(tokenBalance(svm, ata(m.noMint, auth))).toBe(0n);
  expectErr(sendFail(svm, [CU, settleIx({ usdc: env.usdc, marketId })], anyone), "AlreadySettled");

  // Creator fees sweep into the vault (fee_destination = vault USDC) while Live (WP11 F3).
  send(svm, [sweepFeesIx({ collateralMint: env.usdc, feeDestination: env.vaultUsdc })], anyone);

  send(svm, [endEpochIx({ usdc: env.usdc })], anyone);
  expect(fetchVault(svm).state).toBe(0);
  expect(fetchVault(svm).epoch).toBe(1n);
  const final = tokenBalance(svm, env.vaultUsdc);
  expect(final).toBe(50n * USDC + paidBack + fee);

  // The trader can still claim after the vault settled (pm-AMM stays solvent).
  if (outcome === "yes") {
    send(
      svm,
      [CU, claimWinningsIx({ signer: trader.kp.publicKey, marketId, collateralMint: env.usdc, userYes: trader.yes, userNo: trader.no, userCollateral: trader.usdc, amount: trader.yesAmount })],
      trader.kp,
    );
    expect(tokenBalance(svm, trader.usdc)).toBe(trader.yesAmount);
  }

  // Shares redeem pro rata: supply is 150 shares (99 + 50 + 1 locked).
  const supply = shareSupply(svm);
  expect(supply).toBe(150n * USDC);
  withdraw(env, a, 99n * USDC);
  const aOut = tokenBalance(svm, a.usdc);
  expect(aOut).toBe((99n * USDC * final) / supply);
  withdraw(env, b, 50n * USDC);
  const bOut = tokenBalance(svm, b.usdc);
  const fair = (50n * USDC * final) / supply;
  // After A rounds down, B can get at most 1 raw unit more than its exact share.
  expect(bOut >= fair && bOut <= fair + 1n).toBe(true);
  return { final, paidBack, fee, aOut, bOut };
}

describe("epochs", () => {
  it("3. full epoch with a NO outcome: vault gets the pool back plus fees", () => {
    const r = runEpoch("no");
    // The trader's YES expired worthless, so underwriters gain.
    expect(r.final).toBeGreaterThan(150n * USDC);
    expect(r.aOut).toBeGreaterThan(99n * USDC);
  });

  it("4. full epoch with a YES outcome: vault takes a loss, share price drops, nothing fails", () => {
    const r = runEpoch("yes");
    expect(r.final).toBeLessThan(150n * USDC);
    expect(r.aOut).toBeLessThan(99n * USDC);
    expect(r.bOut).toBeLessThan(50n * USDC);
  });

  it("5. two markets in one epoch: end_epoch fails until both are settled", () => {
    const env = setupVault();
    const { svm } = env;
    const a = wallet(env, 200n * USDC);
    deposit(env, a, 200n * USDC);
    send(svm, [startEpochIx({ keeper: env.keeper.publicKey, usdc: env.usdc })], env.keeper);
    const m1 = createMarket(env, 11n);
    const m2 = createMarket(env, 12n);
    allocate(env, 11n, 80n * USDC);
    allocate(env, 12n, 60n * USDC);
    expect(fetchVault(svm).activeAllocations).toBe(2);
    // One allocation per market.
    expect(() => allocate(env, 11n, 1n * USDC)).toThrow();
    // A market that was never created.
    expectErr(sendFail(svm, [CU, allocateIx({ keeper: env.keeper.publicKey, usdc: env.usdc, marketId: 13n, amount: 1n })], env.keeper), "AccountNotInitialized");
    buyYes(env, 11n, 5n * USDC);
    buyYes(env, 12n, 5n * USDC);

    const anyone = fundedKeypair(svm);
    setTime(svm, END_TS + GRACE_SECS);
    expectErr(sendFail(svm, [endEpochIx({ usdc: env.usdc })], anyone), "AllocationsOutstanding");
    send(svm, [resolveIx({ pmMarket: m1.pmMarket })], anyone);
    settle(env, 11n, anyone);
    expect(fetchVault(svm).activeAllocations).toBe(1);
    expectErr(sendFail(svm, [endEpochIx({ usdc: env.usdc })], anyone), "AllocationsOutstanding");
    send(svm, [resolveIx({ pmMarket: m2.pmMarket })], anyone);
    settle(env, 12n, anyone);
    send(svm, [endEpochIx({ usdc: env.usdc })], anyone);
    const v = fetchVault(svm);
    expect(v.state).toBe(0);
    expect(v.epoch).toBe(1n);
    expect(v.activeAllocations).toBe(0);
  });
});

describe("allocate checks", () => {
  it("6. allocate fails for a pm-AMM market that has no TouchMarket", () => {
    const env = setupVault();
    const { svm } = env;
    const a = wallet(env, 100n * USDC);
    deposit(env, a, 100n * USDC);
    // allocate needs Live.
    createMarket(env, 21n);
    expectErr(sendFail(svm, [CU, allocateIx({ keeper: env.keeper.publicKey, usdc: env.usdc, marketId: 21n, amount: 10n * USDC })], env.keeper), "VaultNotLive");
    send(svm, [startEpochIx({ keeper: env.keeper.publicKey, usdc: env.usdc })], env.keeper);

    // A pm-AMM market created directly, not through Backstop.
    const outsider = fundedKeypair(svm);
    send(svm, [initializeMarketIx({ authority: outsider.publicKey, collateralMint: env.usdc, marketId: 99n, endTs: END_TS, name: "not ours", initialPriceBps: 5000 })], outsider);
    expectErr(sendFail(svm, [CU, allocateIx({ keeper: env.keeper.publicKey, usdc: env.usdc, marketId: 99n, amount: 10n * USDC })], env.keeper), "AccountNotInitialized");

    // Keeper only, enough balance, and not after resolution.
    expectErr(sendFail(svm, [CU, allocateIx({ keeper: outsider.publicKey, usdc: env.usdc, marketId: 21n, amount: 10n * USDC })], outsider), "NotKeeper");
    expectErr(sendFail(svm, [CU, allocateIx({ keeper: env.keeper.publicKey, usdc: env.usdc, marketId: 21n, amount: 101n * USDC })], env.keeper), "InsufficientVaultBalance");
    setTime(svm, END_TS + GRACE_SECS);
    send(svm, [resolveIx({ pmMarket: pmMarketAccounts(21n).market })], outsider);
    expectErr(sendFail(svm, [CU, allocateIx({ keeper: env.keeper.publicKey, usdc: env.usdc, marketId: 21n, amount: 10n * USDC })], env.keeper), "AlreadyResolved");
    expect(fetchVault(svm).activeAllocations).toBe(0);
  });
});

describe("share inflation", () => {
  it("7. a tiny first deposit plus a direct transfer does not steal a later deposit", () => {
    const env = setupVault();
    const { svm } = env;
    const attackerStart = 1_010n * USDC;
    const attacker = wallet(env, attackerStart);
    const victim = wallet(env, 100n * USDC);

    // The classic attack needs a first deposit of a few raw units.
    expectErr(sendFail(svm, [vaultDepositIx({ user: attacker.kp.publicKey, usdc: env.usdc, userUsdc: attacker.usdc, amount: 1n })], attacker.kp), "FirstDepositTooSmall");
    // Best the attacker can do: the minimum, then redeem down to 1 raw share.
    deposit(env, attacker, 10n * USDC);
    withdraw(env, attacker, 9n * USDC - 1n);
    expect(tokenBalance(svm, attacker.shares)).toBe(1n);
    expect(shareSupply(svm)).toBe(1n * USDC + 1n); // the locked 1 USDC keeps the supply large
    // Donate 1000 USDC straight to the vault's token account.
    send(svm, [createTransferInstruction(attacker.usdc, env.vaultUsdc, attacker.kp.publicKey, 1_000n * USDC)], attacker.kp);

    deposit(env, victim, 100n * USDC);
    expect(tokenBalance(svm, victim.shares)).toBeGreaterThan(0n);
    withdraw(env, victim, tokenBalance(svm, victim.shares));
    // The victim loses at most rounding dust (well under 0.01 USDC).
    expect(100n * USDC - tokenBalance(svm, victim.usdc)).toBeLessThan(10_000n);

    withdraw(env, attacker, 1n);
    // The attacker loses almost the whole donation to the locked shares.
    expect(tokenBalance(svm, attacker.usdc)).toBeLessThan(attackerStart - 999n * USDC);
  });
});
