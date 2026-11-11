// WP11 security review: one regression test per finding (docs/SECURITY.md, F1..F5).
import { describe, expect, it } from "vitest";
import { ComputeBudgetProgram, Keypair, PublicKey } from "@solana/web3.js";
import { START_TS, createMockUsdc, createSvm, fundedKeypair, pmMarketAccounts, send } from "./harness";
import {
  DOWN,
  Env,
  GRACE_SECS,
  SOL_FEED,
  addBackstopUpgradeable,
  ata,
  configPda,
  createAta,
  createTouchMarketIx,
  fetchConfig,
  initializeIx,
  marketAuthorityPda,
  mintTo,
  recordTouchIx,
  resolveIx,
  sendFail,
  setTime,
  setupEnv,
  sweepFeesIx,
  tokenBalance,
  touchMarketPda,
  writePriceUpdate,
  safePriceUpdate,
} from "./harness/backstop";
import {
  allocateIx,
  allocationPda,
  endEpochIx,
  fetchAllocation,
  fetchVault,
  idlIx,
  initVaultIx,
  settleIx,
  shareMintPda,
  startEpochIx,
  vaultDepositIx,
  vaultAuthorityPda,
  vaultUsdc,
  vaultWithdrawIx,
  vaultPda,
  OPEN_RISK,
  setRiskParamsIx,
} from "./harness/vault";

const CU = ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 });
const USDC = 1_000_000n;
const END_TS = START_TS + 3600n;
const BARRIER = 14_250_000_000n;
const expectErr = (logs: string, name: string) => expect(logs).toMatch(new RegExp(`Error Code: ${name}\\b`));

function setupVault() {
  const env = setupEnv();
  send(env.svm, [initVaultIx({ admin: env.admin.publicKey, usdc: env.usdc }), setRiskParamsIx(env.admin.publicKey, OPEN_RISK)], env.admin);
  return { ...env, vaultUsdc: vaultUsdc(env.usdc) };
}

function wallet(env: Env, usdc: bigint) {
  const kp = fundedKeypair(env.svm);
  const usdcAta = createAta(env.svm, kp, env.usdc, kp.publicKey);
  if (usdc > 0n) mintTo(env.svm, env.admin, env.usdc, usdcAta, usdc);
  return { kp, usdc: usdcAta, shares: ata(shareMintPda(), kp.publicKey) };
}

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

const allocate = (env: Env, marketId: bigint, amount: bigint) =>
  allocateIx({ keeper: env.keeper.publicKey, usdc: env.usdc, marketId, amount });

const abandonIx = (admin: PublicKey, pmMarket: PublicKey) =>
  idlIx("abandon_allocation", { admin, config: configPda(), vault: vaultPda(), allocation: allocationPda(pmMarket), pm_market: pmMarket });

describe("F1: initialize can only be called by the upgrade authority", () => {
  it("a front-runner cannot become admin; the deployer can", () => {
    const svm = createSvm();
    const deployer = fundedKeypair(svm);
    addBackstopUpgradeable(svm, deployer.publicKey);
    const attacker = fundedKeypair(svm);
    const usdc = createMockUsdc(svm, deployer);
    const attackerUsdc = createAta(svm, attacker, usdc, attacker.publicKey);
    const ix = (admin: Keypair, fee: PublicKey) =>
      initializeIx({ admin: admin.publicKey, collateralMint: usdc, keeper: admin.publicKey, feeDestination: fee, graceSecs: GRACE_SECS });
    expectErr(sendFail(svm, [ix(attacker, attackerUsdc)], attacker), "NotUpgradeAuthority");
    send(svm, [ix(deployer, createAta(svm, deployer, usdc, deployer.publicKey))], deployer);
    expect(fetchConfig(svm).admin.equals(deployer.publicKey)).toBe(true);
  });

  it("an immutable program (no upgrade authority) cannot be initialized by anyone", () => {
    const svm = createSvm();
    addBackstopUpgradeable(svm, null);
    const kp = fundedKeypair(svm);
    const usdc = createMockUsdc(svm, kp);
    const fee = createAta(svm, kp, usdc, kp.publicKey);
    expectErr(
      sendFail(svm, [initializeIx({ admin: kp.publicKey, collateralMint: usdc, keeper: kp.publicKey, feeDestination: fee, graceSecs: GRACE_SECS })], kp),
      "NotUpgradeAuthority",
    );
  });
});

describe("F2: pre-created ATAs cannot block initialize or init_vault", () => {
  it("a griefer creating the authority and vault USDC ATAs first does not brick setup", () => {
    const svm = createSvm();
    const admin = fundedKeypair(svm);
    addBackstopUpgradeable(svm, admin.publicKey);
    const griefer = fundedKeypair(svm);
    const usdc = createMockUsdc(svm, admin);
    const fee = createAta(svm, admin, usdc, admin.publicKey);
    createAta(svm, griefer, usdc, marketAuthorityPda());
    send(svm, [initializeIx({ admin: admin.publicKey, collateralMint: usdc, keeper: admin.publicKey, feeDestination: fee, graceSecs: GRACE_SECS })], admin);
    createAta(svm, griefer, usdc, vaultAuthorityPda());
    send(svm, [initVaultIx({ admin: admin.publicKey, usdc })], admin);
    expect(fetchVault(svm).usdcAccount.equals(vaultUsdc(usdc))).toBe(true);
  });
});

describe("F3: fees cannot be sniped by deposit, sweep, withdraw while Open", () => {
  it("sweep while Open is deferred; the sniper gains nothing; the next Live sweep pays holders", () => {
    const env = setupVault();
    const { svm } = env;
    const holder = wallet(env, 100n * USDC);
    send(svm, [vaultDepositIx({ user: holder.kp.publicKey, usdc: env.usdc, userUsdc: holder.usdc, amount: 100n * USDC })], holder.kp);
    // 10 USDC of creator fees waiting in the MarketAuthority ATA.
    const authUsdc = ata(env.usdc, marketAuthorityPda());
    mintTo(svm, env.admin, env.usdc, authUsdc, 10n * USDC);

    const sniper = wallet(env, 1_000n * USDC);
    // Atomic deposit -> sweep -> withdraw. Shares minted = 1000 USDC at a price of 1.
    send(
      svm,
      [
        vaultDepositIx({ user: sniper.kp.publicKey, usdc: env.usdc, userUsdc: sniper.usdc, amount: 1_000n * USDC }),
        sweepFeesIx({ collateralMint: env.usdc, feeDestination: env.vaultUsdc }),
        vaultWithdrawIx({ user: sniper.kp.publicKey, usdc: env.usdc, userUsdc: sniper.usdc, shares: 1_000n * USDC }),
      ],
      sniper.kp,
    );
    expect(tokenBalance(svm, sniper.usdc)).toBeLessThanOrEqual(1_000n * USDC);
    expect(tokenBalance(svm, authUsdc)).toBe(10n * USDC);

    // Once Live, the sweep goes through and only the holders who stayed in benefit.
    send(svm, [startEpochIx({ keeper: env.keeper.publicKey, usdc: env.usdc })], env.keeper);
    send(svm, [sweepFeesIx({ collateralMint: env.usdc, feeDestination: env.vaultUsdc })], holder.kp);
    expect(tokenBalance(svm, authUsdc)).toBe(0n);
    expect(tokenBalance(svm, env.vaultUsdc)).toBe(110n * USDC);
  });
});

describe("F4: no allocation into a touched or expired market", () => {
  it("allocate rejects a touched market and a market past end_ts", () => {
    const env = setupVault();
    const { svm } = env;
    const a = wallet(env, 100n * USDC);
    send(svm, [vaultDepositIx({ user: a.kp.publicKey, usdc: env.usdc, userUsdc: a.usdc, amount: 100n * USDC })], a.kp);
    send(svm, [startEpochIx({ keeper: env.keeper.publicKey, usdc: env.usdc })], env.keeper);
    const touched = createMarket(env, 31n);
    const stale = createMarket(env, 32n);
    setTime(svm, START_TS + 100n);
    const pu = writePriceUpdate(svm, { feedId: SOL_FEED, price: 14_000_000_000n, publishTime: START_TS + 100n });
    send(svm, [recordTouchIx({ touchMarket: touched.touchMarket, priceUpdate: pu })], a.kp);
    // YES is now certain; LP liquidity at the pool's stale price would be free money.
    expectErr(sendFail(svm, [CU, allocate(env, 31n, 10n * USDC)], env.keeper), "AlreadyTouched");
    setTime(svm, END_TS);
    expectErr(sendFail(svm, [CU, allocate(env, 32n, 10n * USDC)], env.keeper), "MarketExpired");
    expect(fetchVault(svm).activeAllocations).toBe(0);
    expect(tokenBalance(svm, env.vaultUsdc)).toBe(100n * USDC);
    void stale;
  });
});

describe("F5: end_epoch cannot be blocked forever", () => {
  it("admin can abandon an allocation in a market that will not resolve soon", () => {
    const env = setupVault();
    const { svm } = env;
    const a = wallet(env, 100n * USDC);
    send(svm, [vaultDepositIx({ user: a.kp.publicKey, usdc: env.usdc, userUsdc: a.usdc, amount: 100n * USDC })], a.kp);
    send(svm, [startEpochIx({ keeper: env.keeper.publicKey, usdc: env.usdc })], env.keeper);
    // UP01 caps end_ts at 30 days out, so "far" is now weeks, not years; the write-off still
    // covers a market pm-AMM can no longer resolve.
    const far = createMarket(env, 41n, START_TS + 29n * 86_400n);
    const near = createMarket(env, 42n);
    send(svm, [CU, allocate(env, 41n, 10n * USDC)], env.keeper);
    send(svm, [CU, allocate(env, 42n, 10n * USDC)], env.keeper);

    setTime(svm, END_TS + GRACE_SECS);
    send(svm, [resolveIx({ pmMarket: near.pmMarket })], a.kp);
    // A resolved market must be settled, not written off.
    expectErr(sendFail(svm, [abandonIx(env.admin.publicKey, near.pmMarket)], env.admin), "MarketResolvedUseSettle");
    send(svm, [CU, settleIx({ usdc: env.usdc, marketId: 42n })], a.kp);

    expectErr(sendFail(svm, [endEpochIx({ usdc: env.usdc })], a.kp), "AllocationsOutstanding");
    expectErr(sendFail(svm, [abandonIx(a.kp.publicKey, far.pmMarket)], a.kp), "NotAdmin");
    send(svm, [abandonIx(env.admin.publicKey, far.pmMarket)], env.admin);
    expect(fetchAllocation(svm, far.pmMarket)!.settled).toBe(true);
    expectErr(sendFail(svm, [abandonIx(env.admin.publicKey, far.pmMarket)], env.admin), "AlreadySettled");

    send(svm, [endEpochIx({ usdc: env.usdc })], a.kp);
    expect(fetchVault(svm).state).toBe(0);
    // Underwriters can leave with the idle USDC.
    send(svm, [vaultWithdrawIx({ user: a.kp.publicKey, usdc: env.usdc, userUsdc: a.usdc, shares: 99n * USDC })], a.kp);
    expect(tokenBalance(svm, a.usdc)).toBeGreaterThan(80n * USDC);
  });
});
