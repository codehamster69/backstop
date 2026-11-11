// End to end through BackstopClient only (plus harness helpers for things the SDK does not do:
// bootstrapping Config, funding wallets, providing pm-AMM liquidity, forging Pyth price accounts).
import { Keypair, PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { BackstopClient, KeypairWallet, PROTOCOL_DAO as SDK_DAO, assetForFeed, feedIdFor } from "../packages/sdk/src/index";
import { PROTOCOL_DAO as PM_DAO } from "@pm-amm/sdk";
import { START_TS, fundedKeypair, send } from "./harness";
import {
  SOL_FEED,
  ata,
  createAta,
  depositLiquidityIx,
  fetchPmMarket,
  marketAuthorityPda,
  mintTo,
  setTime,
  setupEnv,
  tokenBalance,
  DOWN,
  UP,
  safePriceUpdate,
  writePriceUpdate,
  type Env,
} from "./harness/backstop";
import { ComputeBudgetProgram } from "@solana/web3.js";
import { SvmConnection } from "./harness/connection";
import { OPEN_RISK, initVaultIx, fetchVault as fetchVaultRaw, fetchAllocation, setRiskParamsIx, shareSupply } from "./harness/vault";

const WEEK = 7 * 86_400;
const END_TS = Number(START_TS) + WEEK;
const USDC = 1_000_000n;

function setup() {
  const env = setupEnv();
  const conn = new SvmConnection(env.svm);
  const now = () => Number(env.svm.getClock().unixTimestamp);
  const mk = (kp: Keypair) => new BackstopClient(conn.asConnection(), new KeypairWallet(kp), { cluster: "devnet", now });
  // pm-AMM sends half of every swap fee to the DAO's USDC ATA, which must exist.
  createAta(env.svm, env.admin, env.usdc, PM_DAO);
  const trader = fundedKeypair(env.svm);
  const traderUsdc = createAta(env.svm, env.admin, env.usdc, trader.publicKey);
  mintTo(env.svm, env.admin, env.usdc, traderUsdc, 10_000n * USDC);
  return { env, conn, keeper: mk(env.keeper), trader: mk(trader), traderKp: trader, traderUsdc };
}

/** Seeds a pm-AMM market with LP liquidity from the admin wallet (the vault does this in production). */
function seedLiquidity(env: Env, pmMarket: PublicKey, usdcAmount: bigint) {
  const lp = env.admin;
  const lpUsdc = createAta(env.svm, lp, env.usdc, lp.publicKey);
  mintTo(env.svm, lp, env.usdc, lpUsdc, usdcAmount);
  const marketId = fetchPmMarket(env.svm, pmMarket).marketId;
  send(
    env.svm,
    [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }),
      depositLiquidityIx({ signer: lp.publicKey, marketId, collateralMint: env.usdc, userCollateral: lpUsdc, amount: usdcAmount }),
    ],
    lp,
  );
}

describe("constants", () => {
  it("PROTOCOL_DAO matches @pm-amm/sdk and feeds map to assets", () => {
    expect(SDK_DAO.equals(PM_DAO)).toBe(true);
    expect(assetForFeed(SOL_FEED)).toBe("SOL");
    expect(feedIdFor("SOL").equals(SOL_FEED)).toBe(true);
  });
});

describe("BackstopClient: full cover lifecycle", () => {
  it("creates, quotes, buys, touches, resolves, claims and sweeps", async () => {
    const { env, conn, keeper, trader, traderUsdc, traderKp } = setup();

    // create (keeper)
    const cfg = await keeper.fetchConfig();
    expect(cfg.keeper.equals(env.keeper.publicKey)).toBe(true);
    const { touchMarket, pmMarket } = await keeper.createTouchMarket({
      asset: "SOL",
      direction: "down",
      barrier: 142.5,
      endTs: END_TS,
      initialPriceBps: 3416,
      priceUpdate: safePriceUpdate(env.svm, feedIdFor("SOL"), DOWN, 14250000000n),
    });
    seedLiquidity(env, pmMarket, 1_000n * USDC);

    // a second market back to back works without choosing ids by hand
    const second = await keeper.createTouchMarket({ asset: "SOL", direction: "up", barrier: 165, endTs: END_TS, initialPriceBps: 4444, priceUpdate: safePriceUpdate(env.svm, feedIdFor("SOL"), UP, 16500000000n) });
    expect(second.pmMarket.equals(pmMarket)).toBe(false);

    // reads
    const markets = await trader.fetchTouchMarkets();
    expect(markets).toHaveLength(2);
    const down = markets.find((m) => m.direction === "down")!;
    expect(down.address).toBe(touchMarket.toBase58());
    expect(down.pmMarket).toBe(pmMarket.toBase58());
    expect(down).toMatchObject({ asset: "SOL", barrier: 142.5, endTs: END_TS, touched: false, resolved: false });
    expect(down.yesPrice).toBeCloseTo(0.3416, 3);
    expect(down.liquidityUsd).toBeGreaterThan(100);
    expect((await trader.fetchTouchMarkets({ activeOnly: true })).length).toBe(2);

    // quote then buy: tokens on chain within 0.5% of the quote
    const quote = await trader.quoteCover(down, 100);
    expect(quote.premiumUsd).toBeGreaterThan(30); // ~0.34 per token plus 2% fee and impact
    expect(quote.premiumUsd).toBeLessThan(45);
    expect(quote.avgPrice).toBeCloseTo(quote.premiumUsd / 100, 9);
    const usdcBefore = tokenBalance(env.svm, traderUsdc);
    await trader.buyCover(quote, 50);
    const yes = ata((await keeper.pm()).yesMint(pmMarket), traderKp.publicKey);
    const got = Number(tokenBalance(env.svm, yes)) / 1e6;
    console.log("quoted tokens", quote.tokens, "received", got, "premium", quote.premiumUsd);
    expect(got).toBeGreaterThanOrEqual(quote.tokens * 0.995);
    expect(got).toBeLessThanOrEqual(quote.tokens * 1.005);
    expect(Number(usdcBefore - tokenBalance(env.svm, traderUsdc)) / 1e6).toBeCloseTo(quote.premiumUsd, 5);

    const covers = await trader.fetchCovers(traderKp.publicKey);
    expect(covers).toHaveLength(1);
    expect(covers[0]!.tokens).toBeCloseTo(got, 6);
    expect(covers[0]!.valueUsd).toBeGreaterThan(0);

    // sell a bit back: estimated proceeds match the chain
    const est = await trader.quoteSell(down, 10);
    const beforeSell = tokenBalance(env.svm, traderUsdc);
    await trader.sellCover(down, 10, 100);
    const proceeds = Number(tokenBalance(env.svm, traderUsdc) - beforeSell) / 1e6;
    console.log("sell estimate", est, "received", proceeds);
    expect(proceeds).toBeGreaterThan(0);
    expect(Math.abs(proceeds - est) / proceeds).toBeLessThan(0.005);

    // touch inside the window (anyone can post it), then resolve at expiry and claim
    setTime(env.svm, START_TS + 3600n);
    const pu = writePriceUpdate(env.svm, { feedId: SOL_FEED, price: 14_000_000_000n, publishTime: START_TS + 3000n });
    await trader.recordTouch(touchMarket, pu);
    const afterTouch = (await trader.fetchTouchMarkets()).find((m) => m.address === down.address)!;
    expect(afterTouch.touched).toBe(true);
    expect(afterTouch.resolved).toBe(false);
    expect((await trader.fetchTouchMarkets({ activeOnly: true })).map((m) => m.address)).not.toContain(down.address);

    setTime(env.svm, BigInt(END_TS));
    await trader.resolve(touchMarket);
    const resolved = (await trader.fetchTouchMarkets()).find((m) => m.address === down.address)!;
    expect(resolved.resolved).toBe(true);
    expect(resolved.yesPrice).toBe(1);
    expect(fetchPmMarket(env.svm, pmMarket).winningSide).toBe(1);

    const held = Number(tokenBalance(env.svm, yes)) / 1e6;
    const before = tokenBalance(env.svm, traderUsdc);
    await trader.claim(resolved);
    expect(Number(tokenBalance(env.svm, traderUsdc) - before) / 1e6).toBeCloseTo(held, 6);

    // creator fees: swept to the configured destination by anyone
    const authorityAta = ata(env.usdc, marketAuthorityPda());
    const fees = tokenBalance(env.svm, authorityAta);
    expect(fees).toBeGreaterThan(0n);
    const dest = tokenBalance(env.svm, env.feeDestination);
    await trader.sweepFees();
    expect(tokenBalance(env.svm, authorityAta)).toBe(0n);
    expect(tokenBalance(env.svm, env.feeDestination) - dest).toBe(fees);
    void conn;
  });

  it("an untouched market resolves NO after the grace period and pays nothing", async () => {
    const { env, keeper, trader } = setup();
    const { touchMarket, pmMarket } = await keeper.createTouchMarket({ asset: "BTC", direction: "up", barrier: 120_000, endTs: END_TS, initialPriceBps: 500, priceUpdate: safePriceUpdate(env.svm, feedIdFor("BTC"), UP, 12000000000000n) });
    seedLiquidity(env, pmMarket, 500n * USDC);
    setTime(env.svm, BigInt(END_TS));
    await expect(trader.resolve(touchMarket)).rejects.toThrow(/InGracePeriod/);
    setTime(env.svm, BigInt(END_TS) + 601n);
    await trader.resolve(touchMarket);
    expect(fetchPmMarket(env.svm, pmMarket).winningSide).toBe(2);
  });

  it("quoteCover rejects sizes the pool cannot fill and markets without liquidity", async () => {
    const { env, keeper, trader } = setup();
    const { pmMarket } = await keeper.createTouchMarket({ asset: "ETH", direction: "down", barrier: 2_000, endTs: END_TS, initialPriceBps: 3000, priceUpdate: safePriceUpdate(env.svm, feedIdFor("ETH"), DOWN, 200000000000n) });
    const [empty] = await trader.fetchTouchMarkets();
    await expect(trader.quoteCover(empty!, 10)).rejects.toThrow(/liquidity/);
    seedLiquidity(env, pmMarket, 100n * USDC);
    const [market] = await trader.fetchTouchMarkets();
    await expect(trader.quoteCover(market!, 1_000_000)).rejects.toThrow(/liquidity/);
    await expect(trader.quoteCover(market!, 0)).rejects.toThrow(RangeError);
  });
});


describe("BackstopClient: vault epoch", () => {
  it("deposit, start, allocate, trade, resolve NO, settle, end, sweep, withdraw", async () => {
    const { env, keeper, trader, traderKp, traderUsdc, conn } = setup();
    send(env.svm, [initVaultIx({ admin: env.admin.publicKey, usdc: env.usdc }), setRiskParamsIx(env.admin.publicKey, OPEN_RISK)], env.admin);
    const mk = (kp: Keypair) => new BackstopClient(conn.asConnection(), new KeypairWallet(kp), { cluster: "devnet", now: () => Number(env.svm.getClock().unixTimestamp) });
    const under = (usdc: bigint) => {
      const kp = fundedKeypair(env.svm);
      mintTo(env.svm, env.admin, env.usdc, createAta(env.svm, kp, env.usdc, kp.publicKey), usdc);
      return { kp, usdc: ata(env.usdc, kp.publicKey), client: mk(kp) };
    };
    const a = under(100n * USDC);
    const b = under(50n * USDC);

    let v = await a.client.fetchVault();
    expect(v).toMatchObject({ state: "open", epoch: 0, tvlUsd: 0, sharePrice: 1, userShares: 0 });
    await a.client.vaultDeposit(100); // 99 shares + 1 locked
    await b.client.vaultDeposit(50);
    v = await a.client.fetchVault();
    expect(v).toMatchObject({ state: "open", epoch: 0, tvlUsd: 150, sharePrice: 1, userShares: 99 });
    expect((await b.client.fetchVault()).userShares).toBe(50);

    await keeper.startEpoch();
    expect((await a.client.fetchVault()).state).toBe("live");
    await expect(a.client.vaultDeposit(1)).rejects.toThrow(/VaultNotOpen/);

    const { touchMarket, pmMarket } = await keeper.createTouchMarket({ asset: "SOL", direction: "down", barrier: 142.5, endTs: END_TS, initialPriceBps: 3416, priceUpdate: safePriceUpdate(env.svm, feedIdFor("SOL"), DOWN, 14250000000n) });
    await keeper.allocate(pmMarket, 100);
    expect(fetchAllocation(env.svm, pmMarket)).toMatchObject({ amount: 100n * USDC, settled: false });
    expect(fetchVaultRaw(env.svm).activeAllocations).toBe(1);
    // idle 50 + 100 deployed at cost
    expect(await a.client.fetchVault()).toMatchObject({ state: "live", tvlUsd: 150, sharePrice: 1 });

    // a trader buys cover from the vault-funded pool
    const [market] = await trader.fetchTouchMarkets();
    expect(market!.liquidityUsd).toBeGreaterThan(50);
    const quote = await trader.quoteCover(market!, 20);
    await trader.buyCover(quote, 100);

    const anyone = fundedKeypair(env.svm);
    await expect(mk(anyone).settle(pmMarket)).rejects.toThrow(/PmMarketNotResolved/);
    await expect(mk(anyone).endEpoch()).rejects.toThrow(/AllocationsOutstanding/);
    setTime(env.svm, BigInt(END_TS) + 601n);
    await mk(anyone).resolve(touchMarket);
    await mk(anyone).settle(pmMarket);
    expect(fetchAllocation(env.svm, pmMarket)!.settled).toBe(true);
    await mk(anyone).endEpoch();
    await mk(anyone).sweepFees();

    // NO outcome: underwriters gain the premium and the creator fees
    v = await a.client.fetchVault();
    expect(v.state).toBe("open");
    expect(v.epoch).toBe(1);
    expect(v.tvlUsd).toBeGreaterThan(150);
    expect(v.sharePrice).toBeGreaterThan(1);
    expect(v.sharePrice).toBeCloseTo(v.tvlUsd / (Number(shareSupply(env.svm)) / 1e6), 9);

    const before = tokenBalance(env.svm, a.usdc);
    await a.client.vaultWithdraw(99);
    const out = Number(tokenBalance(env.svm, a.usdc) - before) / 1e6;
    expect(out).toBeCloseTo(99 * v.sharePrice, 3);
    expect(out).toBeGreaterThan(99);
    expect((await a.client.fetchVault()).userShares).toBe(0);
    void traderKp;
    void traderUsdc;
  });
});
