// UP01 in-place upgrade safety: accounts dumped from devnet with the old program (layouts
// unchanged since WP11) must load and work under the new program. The snapshot comes from
// `node scripts/dump-devnet-accounts.mjs` (also run by `pnpm fixtures`).
//
// Only signing keys are swapped so the test can sign: `Config.admin`, `Config.keeper` and the
// mock USDC mint authority get test keypairs. Every other byte is the devnet byte.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ComputeBudgetProgram, Keypair, PublicKey } from "@solana/web3.js";
import { FIXTURES, createSvm, fundedKeypair, send } from "./harness";
import {
  PROTOCOL_DAO,
  SOL_FEED,
  SWAP_USDC_TO_YES,
  addBackstopUpgradeable,
  ata,
  configPda,
  createAta,
  createTouchMarketIx,
  fetchConfig,
  fetchTouchMarket,
  marketAuthorityPda,
  mintTo,
  recordTouchIx,
  resolveIx,
  safePriceUpdate,
  sendFail,
  setTime,
  swapIx,
  tokenBalance,
  writePriceUpdate,
} from "./harness/backstop";
import {
  DEFAULT_RISK,
  collectPayoutIx,
  fetchPayoutLedger,
  fetchRisk,
  fetchVault,
  payoutIx,
  setRiskParamsIx,
  settleIx,
  shareMintPda,
  shareSupply,
  vaultDepositIx,
  vaultPda,
  vaultWithdrawIx,
  allocationPda,
  idlIx,
} from "./harness/vault";
import type { TestSvm } from "./harness/svm";

const CU = ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 });
const USDC = 1_000_000n;
const expectErr = (logs: string, name: string) => expect(logs).toMatch(new RegExp(`Error Code: ${name}\\b`));

interface Dumped {
  address: string;
  owner: string;
  lamports: number;
  data: string;
}
const SNAPSHOT = JSON.parse(readFileSync(join(FIXTURES, "accounts", "devnet-snapshot.json"), "utf8")) as {
  dumpedAt: number;
  accounts: Record<string, Dumped>;
};
const dumped = (name: string): Dumped => {
  const a = SNAPSHOT.accounts[name];
  if (!a) throw new Error(`${name} missing from devnet-snapshot.json`);
  return a;
};
const key = (name: string) => new PublicKey(dumped(name).address);

function loadSnapshot() {
  const svm = createSvm();
  const admin = fundedKeypair(svm);
  const keeper = fundedKeypair(svm);
  addBackstopUpgradeable(svm, admin.publicKey);
  for (const [name, a] of Object.entries(SNAPSHOT.accounts)) {
    const data = Buffer.from(a.data, "base64");
    if (name === "config") {
      admin.publicKey.toBuffer().copy(data, 8); // Config.admin
      keeper.publicKey.toBuffer().copy(data, 40); // Config.keeper
    }
    if (name === "collateralMint") {
      data.writeUInt32LE(1, 0); // COption::Some
      admin.publicKey.toBuffer().copy(data, 4); // mint_authority
    }
    svm.setAccount(new PublicKey(a.address), { lamports: BigInt(a.lamports), data, owner: new PublicKey(a.owner) });
  }
  setTime(svm, BigInt(SNAPSHOT.dumpedAt));
  return { svm, admin, keeper, usdc: key("collateralMint"), vaultUsdc: key("vaultUsdc") };
}

function wallet(svm: TestSvm, admin: Keypair, usdc: PublicKey, amount: bigint) {
  const kp = fundedKeypair(svm);
  const usdcAta = createAta(svm, kp, usdc, kp.publicKey);
  if (amount > 0n) mintTo(svm, admin, usdc, usdcAta, amount);
  return { kp, usdc: usdcAta, shares: ata(shareMintPda(), kp.publicKey) };
}

/** pm-AMM market id of the dumped market, from the pm-AMM `Market` account. */
const dumpedMarketId = () => Buffer.from(dumped("pmMarket").data, "base64").readBigUInt64LE(40);

describe("in-place upgrade over devnet accounts", () => {
  it("old Config, Vault, TouchMarket and Allocation load; the upgrade path (set_risk_params) then deposit, payout and collect work", () => {
    const env = loadSnapshot();
    const { svm, admin, keeper, usdc } = env;

    // Old layouts decode.
    const config = fetchConfig(svm);
    expect(config.collateralMint.equals(usdc)).toBe(true);
    expect(config.nextMarketNonce).toBeGreaterThan(0n);
    const vault = fetchVault(svm);
    expect(vault.usdcAccount.equals(env.vaultUsdc)).toBe(true);
    const tm = fetchTouchMarket(svm, key("touchMarket"));
    expect(tm.pmMarket.equals(key("pmMarket"))).toBe(true);
    expect(tm.touched).toBe(false);

    // Before the admin step, vault instructions need RiskState.
    const u = wallet(svm, admin, usdc, 100n * USDC);
    expect(sendFail(svm, [vaultDepositIx({ user: u.kp.publicKey, usdc, userUsdc: u.usdc, amount: 50n * USDC })], u.kp)).toMatch(
      /AccountNotInitialized/,
    );

    // The upgrade path: one admin call.
    send(svm, [setRiskParamsIx(admin.publicKey, DEFAULT_RISK)], admin);
    expect(fetchRisk(svm)).toMatchObject({ reserveBps: 3000, maxAllocationBps: 2000, payoutsOutstanding: 0n });

    // An old Allocation loads (the settled flag is read, so it is refused by name, not by layout).
    const oldAllocation = SNAPSHOT.accounts.allocation;
    if (oldAllocation) {
      const pm = new PublicKey(Buffer.from(oldAllocation.data, "base64").subarray(8, 40));
      const abandon = idlIx("abandon_allocation", { admin: admin.publicKey, config: configPda(), vault: vaultPda(), allocation: allocationPda(pm), pm_market: pm });
      expectErr(sendFail(svm, [abandon], admin), "AlreadySettled");
    }

    // Deposit and withdraw over the real vault, priced on its real balance and supply.
    if (vault.state === 0) {
      const supply = shareSupply(svm);
      const balance = tokenBalance(svm, env.vaultUsdc);
      send(svm, [vaultDepositIx({ user: u.kp.publicKey, usdc, userUsdc: u.usdc, amount: 50n * USDC })], u.kp);
      const minted = tokenBalance(svm, u.shares);
      expect(minted).toBe(supply === 0n ? 50n * USDC - USDC : (50n * USDC * supply) / balance);
      send(svm, [vaultWithdrawIx({ user: u.kp.publicKey, usdc, userUsdc: u.usdc, shares: minted })], u.kp);
      expect(tokenBalance(svm, u.usdc)).toBeGreaterThanOrEqual(100n * USDC - 1n);
    }

    // The old TouchMarket: a trader buys YES, the touch is recorded, the vault pays at the touch.
    const marketId = dumpedMarketId();
    const yesMint = key("yesMint");
    const t = wallet(svm, admin, usdc, 20n * USDC);
    const yes = createAta(svm, t.kp, yesMint, t.kp.publicKey);
    const no = createAta(svm, t.kp, key("noMint"), t.kp.publicKey);
    const daoUsdc = createAta(svm, t.kp, usdc, PROTOCOL_DAO);
    send(
      svm,
      [
        CU,
        swapIx({
          signer: t.kp.publicKey,
          marketId,
          collateralMint: usdc,
          userCollateral: t.usdc,
          userYes: yes,
          userNo: no,
          daoUsdc,
          creatorUsdc: ata(usdc, marketAuthorityPda()),
          direction: SWAP_USDC_TO_YES,
          amountIn: 2n * USDC,
          minOutput: 1n,
        }),
      ],
      t.kp,
    );
    const yesAmount = tokenBalance(svm, yes);
    expect(yesAmount).toBeGreaterThan(0n);

    const now = svm.getClock().unixTimestamp;
    const crossing = tm.direction === 0 ? tm.barrierE8 - 1n : tm.barrierE8 + 1n;
    const pu = writePriceUpdate(svm, { feedId: tm.feedId, price: crossing, publishTime: now });
    send(svm, [recordTouchIx({ touchMarket: key("touchMarket"), priceUpdate: pu })], t.kp);

    // Make sure the vault can pay (devnet balances vary).
    mintTo(svm, admin, usdc, env.vaultUsdc, yesAmount);
    const before = tokenBalance(svm, t.usdc);
    send(svm, [CU, payoutIx({ caller: t.kp.publicKey, holder: t.kp.publicKey, holderYes: yes, usdc, marketId, amount: yesAmount })], t.kp);
    expect(tokenBalance(svm, t.usdc)).toBe(before + yesAmount);
    expect(fetchRisk(svm).payoutsOutstanding).toBe(yesAmount);

    // Expiry, resolution by the old TouchMarket, collection into the vault.
    setTime(svm, tm.endTs);
    send(svm, [resolveIx({ pmMarket: key("pmMarket") })], t.kp);
    const vaultBefore = tokenBalance(svm, env.vaultUsdc);
    send(svm, [CU, collectPayoutIx({ caller: t.kp.publicKey, usdc, marketId })], t.kp);
    expect(tokenBalance(svm, env.vaultUsdc)).toBe(vaultBefore + yesAmount);
    expect(fetchPayoutLedger(svm, key("pmMarket"))!.collected).toBe(true);
    expect(fetchRisk(svm).payoutsOutstanding).toBe(0n);
    // This market had no vault allocation: settle has nothing to settle.
    expect(sendFail(svm, [CU, settleIx({ usdc, marketId })], t.kp)).toMatch(/AccountNotInitialized|AlreadySettled/);
  });

  it("the old Config keeps creating markets (nonce read and bumped) with the new price guard", () => {
    const { svm, keeper, usdc } = loadSnapshot();
    const nonce = fetchConfig(svm).nextMarketNonce;
    const now = svm.getClock().unixTimestamp;
    const barrierE8 = 5_000_000_000n;
    send(
      svm,
      [
        createTouchMarketIx({
          keeper: keeper.publicKey,
          collateralMint: usdc,
          marketId: nonce,
          feedId: SOL_FEED,
          direction: 0,
          barrierE8,
          endTs: now + 86_400n,
          initialPriceBps: 500,
          name: "SOL<=50 upgrade test",
          priceUpdate: safePriceUpdate(svm, SOL_FEED, 0, barrierE8),
        }),
      ],
      keeper,
    );
    expect(fetchConfig(svm).nextMarketNonce).toBe(nonce + 1n);
  });
});
