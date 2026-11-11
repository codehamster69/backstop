import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ComputeBudgetProgram, Keypair, PublicKey } from "@solana/web3.js";

const CU = ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 });
import { FIXTURES, START_TS, fundedKeypair, pmMarketAccounts, send } from "./harness";
import {
  BACKSTOP_IDL_PATH,
  BTC_FEED,
  DOWN,
  Env,
  GRACE_SECS,
  PROTOCOL_DAO,
  PRICE_UPDATE_V2_DISC,
  SOL_FEED,
  SWAP_USDC_TO_YES,
  UP,
  ata,
  claimWinningsIx,
  createAta,
  createTouchMarketIx,
  depositLiquidityIx,
  fetchConfig,
  fetchPmMarket,
  fetchTouchMarket,
  initializeIx,
  marketAuthorityPda,
  mintTo,
  recordTouchIx,
  resolveIx,
  sendFail,
  setConfigIx,
  setTime,
  setupEnv,
  swapIx,
  sweepFeesIx,
  tokenBalance,
  touchMarketPda,
  safePriceUpdate,
  writePriceUpdate,
} from "./harness/backstop";

const END_TS = START_TS + 3600n;
const E8 = 100_000_000n;
const DOWN_BARRIER = 14_250_000_000n; // 142.50
const UP_BARRIER = 16_500_000_000n; // 165.00

function createMarket(env: Env, p: { marketId: bigint; direction: number; barrierE8: bigint; endTs?: bigint; signer?: Keypair }) {
  const signer = p.signer ?? env.keeper;
  const ix = createTouchMarketIx({
    keeper: signer.publicKey,
    collateralMint: env.usdc,
    marketId: p.marketId,
    feedId: SOL_FEED,
    direction: p.direction,
    barrierE8: p.barrierE8,
    endTs: p.endTs ?? END_TS,
    initialPriceBps: 3416,
    name: p.direction === DOWN ? "SOL<=142.50 by 2027-01-15 08:00Z" : "SOL>=165.00 by 2027-01-15 08:00Z",
    priceUpdate: safePriceUpdate(env.svm, SOL_FEED, p.direction, p.barrierE8),
  });
  const res = send(env.svm, [ix], signer);
  const pmMarket = pmMarketAccounts(p.marketId).market;
  return { pmMarket, touchMarket: touchMarketPda(pmMarket), logs: res.logs() };
}

const touch = (env: Env, touchMarket: PublicKey, priceUpdate: PublicKey) =>
  recordTouchIx({ touchMarket, priceUpdate });

const expectErr = (logs: string, name: string) => expect(logs).toMatch(new RegExp(`Error Code: ${name}\\b`));

describe("initialize and set_config", () => {
  it("stores config and creates the authority USDC ATA", () => {
    const env = setupEnv();
    const c = fetchConfig(env.svm);
    expect(c.admin.equals(env.admin.publicKey)).toBe(true);
    expect(c.keeper.equals(env.keeper.publicKey)).toBe(true);
    expect(c.collateralMint.equals(env.usdc)).toBe(true);
    expect(c.feeDestination.equals(env.feeDestination)).toBe(true);
    expect(c.graceSecs).toBe(GRACE_SECS);
    expect(c.nextMarketNonce).toBe(0n);
    expect(env.svm.getAccount(ata(env.usdc, marketAuthorityPda()))).not.toBeNull();
  });

  it("cannot be initialized twice", () => {
    const env = setupEnv();
    const ix = initializeIx({ admin: env.keeper.publicKey, collateralMint: env.usdc, keeper: env.keeper.publicKey, feeDestination: env.feeDestination, graceSecs: 1n });
    const logs = sendFail(env.svm, [ix], env.keeper);
    expect(logs).toMatch(/already in use/);
  });

  it("admin can set_config, non-admin cannot (test 8)", () => {
    const env = setupEnv();
    const newKeeper = Keypair.generate().publicKey;
    const other = fundedKeypair(env.svm);
    const logs = sendFail(env.svm, [setConfigIx({ admin: other.publicKey, keeper: newKeeper, feeDestination: env.feeDestination, graceSecs: 60n })], other);
    expectErr(logs, "NotAdmin");

    send(env.svm, [setConfigIx({ admin: env.admin.publicKey, keeper: newKeeper, feeDestination: env.feeDestination, graceSecs: 60n })], env.admin);
    const c = fetchConfig(env.svm);
    expect(c.keeper.equals(newKeeper)).toBe(true);
    expect(c.graceSecs).toBe(60n);

    expectErr(
      sendFail(env.svm, [setConfigIx({ admin: env.admin.publicKey, keeper: newKeeper, feeDestination: env.feeDestination, graceSecs: -1n })], env.admin),
      "InvalidGrace",
    );
  });
});

describe("create_touch_market", () => {
  it("creates a Down market owned by MarketAuthority, through 4 CPI levels (test 1)", () => {
    const env = setupEnv();
    const keeperBefore = env.svm.getBalance(env.keeper.publicKey)!;
    const { pmMarket, touchMarket, logs } = createMarket(env, { marketId: 7n, direction: DOWN, barrierE8: DOWN_BARRIER });

    const tm = fetchTouchMarket(env.svm, touchMarket);
    expect(tm.pmMarket.equals(pmMarket)).toBe(true);
    expect(tm.feedId.equals(SOL_FEED)).toBe(true);
    expect(tm.direction).toBe(DOWN);
    expect(tm.barrierE8).toBe(DOWN_BARRIER);
    expect(tm.startTs).toBe(START_TS);
    expect(tm.endTs).toBe(END_TS);
    expect(tm.touched).toBe(false);
    expect(tm.touchedPriceE8).toBe(0n);
    expect(tm.touchedPublishTime).toBe(0n);
    expect(tm.resolved).toBe(false);

    const pm = fetchPmMarket(env.svm, pmMarket);
    expect(pm.authority.equals(marketAuthorityPda())).toBe(true);
    expect(pm.marketId).toBe(7n);
    expect(pm.endTs).toBe(END_TS);
    expect(fetchConfig(env.svm).nextMarketNonce).toBe(8n);

    // backstop [1] -> pm-AMM [2] -> Metaplex [3] -> System [4]
    expect(logs.join("\n")).toMatch(/Program metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s invoke \[3\]/);
    expect(logs.join("\n")).toMatch(/Program 11111111111111111111111111111111 invoke \[4\]/);

    // MarketAuthority keeps only its rent-exempt minimum; the surplus went back to the keeper.
    const authLamports = env.svm.getBalance(marketAuthorityPda())!;
    expect(authLamports).toBe(env.svm.minimumBalanceForRentExemption(0n));
    const spent = keeperBefore - env.svm.getBalance(env.keeper.publicKey)!;
    expect(spent).toBeLessThan(100_000_000n); // < 0.1 SOL all in
  });

  it("creates many markets back to back with the authority topped up each time", () => {
    const env = setupEnv();
    for (const id of [1n, 2n, 10n]) createMarket(env, { marketId: id, direction: id % 2n === 0n ? UP : DOWN, barrierE8: DOWN_BARRIER });
    expect(fetchConfig(env.svm).nextMarketNonce).toBe(11n);
    expectErr(
      sendFail(
        env.svm,
        [createTouchMarketIx({ keeper: env.keeper.publicKey, collateralMint: env.usdc, marketId: 5n, feedId: SOL_FEED, direction: DOWN, barrierE8: 1n, endTs: END_TS, initialPriceBps: 5000, name: "x", priceUpdate: safePriceUpdate(env.svm, SOL_FEED, DOWN, 1n) })],
        env.keeper,
      ),
      "MarketIdTooLow",
    );
  });

  it("non-keeper cannot create a market (test 8)", () => {
    const env = setupEnv();
    const other = fundedKeypair(env.svm);
    const ix = createTouchMarketIx({ keeper: other.publicKey, collateralMint: env.usdc, marketId: 1n, feedId: SOL_FEED, direction: DOWN, barrierE8: DOWN_BARRIER, endTs: END_TS, initialPriceBps: 5000, name: "x", priceUpdate: safePriceUpdate(env.svm, SOL_FEED, DOWN, DOWN_BARRIER) });
    expectErr(sendFail(env.svm, [ix], other), "NotKeeper");
  });

  it("rejects bad direction, barrier and end_ts", () => {
    const env = setupEnv();
    const base = { keeper: env.keeper.publicKey, collateralMint: env.usdc, marketId: 1n, feedId: SOL_FEED, direction: DOWN, barrierE8: DOWN_BARRIER, endTs: END_TS, initialPriceBps: 5000, name: "x", priceUpdate: safePriceUpdate(env.svm, SOL_FEED, DOWN, DOWN_BARRIER) };
    expectErr(sendFail(env.svm, [createTouchMarketIx({ ...base, direction: 2 })], env.keeper), "InvalidDirection");
    expectErr(sendFail(env.svm, [createTouchMarketIx({ ...base, barrierE8: 0n })], env.keeper), "InvalidBarrier");
    expectErr(sendFail(env.svm, [createTouchMarketIx({ ...base, endTs: START_TS })], env.keeper), "InvalidEndTs");
    // pm-AMM's own checks still apply (end_ts must be > now + 300)
    expect(sendFail(env.svm, [createTouchMarketIx({ ...base, endTs: START_TS + 100n })], env.keeper)).toMatch(/InvalidDuration/);
  });
});

for (const dir of [
  { name: "Down", direction: DOWN, barrier: DOWN_BARRIER, hit: DOWN_BARRIER, exact: DOWN_BARRIER, miss: DOWN_BARRIER + 1n },
  { name: "Up", direction: UP, barrier: UP_BARRIER, hit: UP_BARRIER + 5n * E8, exact: UP_BARRIER, miss: UP_BARRIER - 1n },
]) {
  describe(`record_touch on a ${dir.name} market (tests ${dir.name === "Down" ? "2-3" : "4"})`, () => {
    const setup = () => {
      const env = setupEnv();
      const m = createMarket(env, { marketId: 1n, direction: dir.direction, barrierE8: dir.barrier });
      setTime(env.svm, START_TS + 100n);
      return { env, ...m };
    };

    it("succeeds with a price at the barrier inside the window", () => {
      const { env, touchMarket } = setup();
      const pu = writePriceUpdate(env.svm, { feedId: SOL_FEED, price: dir.exact, publishTime: START_TS + 50n });
      send(env.svm, [touch(env, touchMarket, pu)], env.keeper);
      const tm = fetchTouchMarket(env.svm, touchMarket);
      expect(tm.touched).toBe(true);
      expect(tm.touchedPriceE8).toBe(dir.exact);
      expect(tm.touchedPublishTime).toBe(START_TS + 50n);
    });

    it("succeeds beyond the barrier, normalizing a non-e8 exponent, and at the window edges", () => {
      const { env, touchMarket } = setup();
      // exponent -5: price is in 1e-5 units
      const pu = writePriceUpdate(env.svm, { feedId: SOL_FEED, price: dir.hit / 1000n, exponent: -5, publishTime: END_TS });
      send(env.svm, [touch(env, touchMarket, pu)], env.keeper);
      const tm = fetchTouchMarket(env.svm, touchMarket);
      expect(tm.touchedPriceE8).toBe((dir.hit / 1000n) * 1000n);
      expect(tm.touchedPublishTime).toBe(END_TS);

      const env2 = setup();
      const pu2 = writePriceUpdate(env2.env.svm, { feedId: SOL_FEED, price: dir.hit, publishTime: START_TS });
      send(env2.env.svm, [touch(env2.env, env2.touchMarket, pu2)], env2.env.keeper);
      expect(fetchTouchMarket(env2.env.svm, env2.touchMarket).touched).toBe(true);
    });

    it("fails for wrong owner, wrong feed, out-of-window time, price not through barrier, partial verification, bad discriminator", () => {
      const { env, touchMarket } = setup();
      const ok = { feedId: SOL_FEED, price: dir.hit, publishTime: START_TS + 50n };
      const cases: [Parameters<typeof writePriceUpdate>[1], string][] = [
        [{ ...ok, owner: Keypair.generate().publicKey }, "InvalidPriceOwner"],
        [{ ...ok, feedId: BTC_FEED }, "FeedMismatch"],
        [{ ...ok, publishTime: START_TS - 1n }, "PublishTimeBeforeStart"],
        [{ ...ok, publishTime: END_TS + 1n }, "PublishTimeAfterEnd"],
        [{ ...ok, price: dir.miss }, "BarrierNotTouched"],
        [{ ...ok, price: dir.miss * 10n, exponent: -9 }, "BarrierNotTouched"],
        [{ ...ok, verification: { partial: 5 } }, "PriceNotFullyVerified"],
        [{ ...ok, discriminator: Buffer.alloc(8, 7) }, "InvalidPriceAccount"],
        [{ ...ok, price: 0n }, "NonPositivePrice"],
      ];
      for (const [params, error] of cases) {
        const pu = writePriceUpdate(env.svm, params);
        expectErr(sendFail(env.svm, [touch(env, touchMarket, pu)], env.keeper), error);
      }
      expect(PRICE_UPDATE_V2_DISC.length).toBe(8);
      expect(fetchTouchMarket(env.svm, touchMarket).touched).toBe(false);
    });

    it("fails when already touched", () => {
      const { env, touchMarket } = setup();
      send(env.svm, [touch(env, touchMarket, writePriceUpdate(env.svm, { feedId: SOL_FEED, price: dir.hit, publishTime: START_TS + 50n }))], env.keeper);
      const again = writePriceUpdate(env.svm, { feedId: SOL_FEED, price: dir.hit, publishTime: START_TS + 60n });
      expectErr(sendFail(env.svm, [touch(env, touchMarket, again)], env.keeper), "AlreadyTouched");
      expect(fetchTouchMarket(env.svm, touchMarket).touchedPublishTime).toBe(START_TS + 50n);
    });
  });
}

describe("resolve (test 5)", () => {
  it("fails before end_ts; untouched fails during grace then resolves NO", () => {
    const env = setupEnv();
    const { pmMarket, touchMarket } = createMarket(env, { marketId: 1n, direction: DOWN, barrierE8: DOWN_BARRIER });
    setTime(env.svm, END_TS - 1n);
    expectErr(sendFail(env.svm, [resolveIx({ pmMarket })], env.keeper), "NotExpired");
    setTime(env.svm, END_TS);
    expectErr(sendFail(env.svm, [resolveIx({ pmMarket })], env.keeper), "InGracePeriod");
    setTime(env.svm, END_TS + GRACE_SECS - 1n);
    expectErr(sendFail(env.svm, [resolveIx({ pmMarket })], env.keeper), "InGracePeriod");

    // A late proof of a touch inside the window is still accepted during grace,
    // but a print after end_ts is not.
    const late = writePriceUpdate(env.svm, { feedId: SOL_FEED, price: DOWN_BARRIER - E8, publishTime: END_TS + 10n });
    expectErr(sendFail(env.svm, [touch(env, touchMarket, late)], env.keeper), "PublishTimeAfterEnd");

    setTime(env.svm, END_TS + GRACE_SECS);
    const anyone = fundedKeypair(env.svm);
    send(env.svm, [resolveIx({ pmMarket })], anyone);
    expect(fetchTouchMarket(env.svm, touchMarket).resolved).toBe(true);
    const pm = fetchPmMarket(env.svm, pmMarket);
    expect(pm.resolved).toBe(true);
    expect(pm.winningSide).toBe(2); // NO

    expectErr(sendFail(env.svm, [resolveIx({ pmMarket })], anyone), "AlreadyResolved");
    const proof = writePriceUpdate(env.svm, { feedId: SOL_FEED, price: DOWN_BARRIER, publishTime: START_TS + 1n });
    expectErr(sendFail(env.svm, [touch(env, touchMarket, proof)], env.keeper), "AlreadyResolved");
  });

  it("a touch proven late during grace resolves YES", () => {
    const env = setupEnv();
    const { pmMarket, touchMarket } = createMarket(env, { marketId: 1n, direction: DOWN, barrierE8: DOWN_BARRIER });
    setTime(env.svm, END_TS + 100n);
    const proof = writePriceUpdate(env.svm, { feedId: SOL_FEED, price: DOWN_BARRIER, publishTime: END_TS - 5n });
    send(env.svm, [touch(env, touchMarket, proof)], env.keeper);
    send(env.svm, [resolveIx({ pmMarket })], env.keeper);
    expect(fetchPmMarket(env.svm, pmMarket).winningSide).toBe(1);
  });

  it("touched resolves YES right at end_ts", () => {
    const env = setupEnv();
    const { pmMarket, touchMarket } = createMarket(env, { marketId: 1n, direction: UP, barrierE8: UP_BARRIER });
    setTime(env.svm, START_TS + 10n);
    send(env.svm, [touch(env, touchMarket, writePriceUpdate(env.svm, { feedId: SOL_FEED, price: UP_BARRIER, publishTime: START_TS + 10n }))], env.keeper);
    setTime(env.svm, END_TS - 1n);
    expectErr(sendFail(env.svm, [resolveIx({ pmMarket })], env.keeper), "NotExpired");
    setTime(env.svm, END_TS);
    send(env.svm, [resolveIx({ pmMarket })], env.keeper);
    const pm = fetchPmMarket(env.svm, pmMarket);
    expect(pm.resolved).toBe(true);
    expect(pm.winningSide).toBe(1); // YES
  });

  it("rejects a pm market that does not belong to the TouchMarket", () => {
    const env = setupEnv();
    const a = createMarket(env, { marketId: 1n, direction: DOWN, barrierE8: DOWN_BARRIER });
    const b = createMarket(env, { marketId: 2n, direction: DOWN, barrierE8: DOWN_BARRIER });
    setTime(env.svm, END_TS + GRACE_SECS);
    expectErr(sendFail(env.svm, [resolveIx({ pmMarket: b.pmMarket, touchMarket: a.touchMarket })], env.keeper), "WrongPmMarket");
  });
});

describe("trading, fees and claims (tests 6-7)", () => {
  it("creator fee lands in the authority ATA, sweep_fees moves it, YES pays 1 USDC per token", () => {
    const env = setupEnv();
    const { svm, admin, usdc } = env;
    const marketId = 3n;
    const { pmMarket, touchMarket } = createMarket(env, { marketId, direction: DOWN, barrierE8: DOWN_BARRIER });
    const a = pmMarketAccounts(marketId);

    // LP seeds the pool.
    const lp = fundedKeypair(svm);
    const lpUsdc = createAta(svm, lp, usdc, lp.publicKey);
    mintTo(svm, admin, usdc, lpUsdc, 1_000_000_000n); // 1000 USDC
    send(svm, [CU, depositLiquidityIx({ signer: lp.publicKey, marketId, collateralMint: usdc, userCollateral: lpUsdc, amount: 1_000_000_000n })], lp);

    // Trader buys YES with 100 USDC.
    const trader = fundedKeypair(svm);
    const traderUsdc = createAta(svm, trader, usdc, trader.publicKey);
    const traderYes = createAta(svm, trader, a.yesMint, trader.publicKey);
    const traderNo = createAta(svm, trader, a.noMint, trader.publicKey);
    const daoUsdc = createAta(svm, trader, usdc, PROTOCOL_DAO);
    const authorityUsdc = ata(usdc, marketAuthorityPda());
    mintTo(svm, admin, usdc, traderUsdc, 100_000_000n);
    send(
      svm,
      [
        CU,
        swapIx({
          signer: trader.publicKey,
          marketId,
          collateralMint: usdc,
          userCollateral: traderUsdc,
          userYes: traderYes,
          userNo: traderNo,
          daoUsdc,
          creatorUsdc: authorityUsdc,
          direction: SWAP_USDC_TO_YES,
          amountIn: 100_000_000n,
          minOutput: 1n,
        }),
      ],
      trader,
    );
    const yes = tokenBalance(svm, traderYes);
    expect(yes).toBeGreaterThan(100_000_000n); // YES costs < 1 USDC
    expect(tokenBalance(svm, authorityUsdc)).toBe(1_000_000n); // half of 2% of 100 USDC
    expect(tokenBalance(svm, daoUsdc)).toBe(1_000_000n);

    // Fees sweep to fee_destination (permissionless).
    const anyone = fundedKeypair(svm);
    const destBefore = tokenBalance(svm, env.feeDestination);
    send(svm, [sweepFeesIx({ collateralMint: usdc, feeDestination: env.feeDestination })], anyone);
    expect(tokenBalance(svm, env.feeDestination) - destBefore).toBe(1_000_000n);
    expect(tokenBalance(svm, authorityUsdc)).toBe(0n);
    // A second sweep is a no-op, and a wrong destination is rejected.
    send(svm, [sweepFeesIx({ collateralMint: usdc, feeDestination: env.feeDestination })], anyone);
    expectErr(sendFail(svm, [sweepFeesIx({ collateralMint: usdc, feeDestination: traderUsdc })], anyone), "InvalidFeeDestination");

    // Touch, resolve YES, claim.
    setTime(svm, START_TS + 200n);
    send(svm, [touch(env, touchMarket, writePriceUpdate(svm, { feedId: SOL_FEED, price: 14_000_000_000n, publishTime: START_TS + 200n }))], env.keeper);
    setTime(svm, END_TS);
    send(svm, [resolveIx({ pmMarket })], anyone);
    const usdcBefore = tokenBalance(svm, traderUsdc);
    send(
      svm,
      [CU, claimWinningsIx({ signer: trader.publicKey, marketId, collateralMint: usdc, userYes: traderYes, userNo: traderNo, userCollateral: traderUsdc, amount: yes })],
      trader,
    );
    expect(tokenBalance(svm, traderUsdc) - usdcBefore).toBe(yes);
    expect(tokenBalance(svm, traderYes)).toBe(0n);
  });
});

describe("artifacts", () => {
  it("committed IDL matches the anchor build output", () => {
    const built = join(FIXTURES, "..", "..", "target", "idl", "backstop.json");
    if (!existsSync(built)) return; // no local anchor build; the .so check in setupEnv still applies
    expect(JSON.parse(readFileSync(BACKSTOP_IDL_PATH, "utf8"))).toEqual(JSON.parse(readFileSync(built, "utf8")));
  });
});

