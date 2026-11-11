import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { PACKAGE_NAME, PROTOCOL_DAO, USDC_MINTS, assetForFeed, authorityUsdcAta, configPda, feedIdFor, marketAuthorityPda, touchMarketPda } from "./index";
import { decodeTouchMarket } from "./accounts";
import { BACKSTOP_IDL } from "./constants";
import { maxYesFillable, poolAt, poolPrice, usdcForSellingYes, usdcForYes, yesForUsdc, type Pool } from "./curve";

// 1000 USDC deposit at ~34% price, one week left (numbers from a real pm-AMM market).
const pool: Pool = { reserveYes: 1_000_000_000, reserveNo: 358_090_469.01, lEff: 1_572_920_307.7 };

describe("constants and pdas", () => {
  it("loads", () => expect(PACKAGE_NAME).toBe("@backstop/sdk"));
  it("maps feed ids to assets", () => {
    expect(assetForFeed(feedIdFor("BTC"))).toBe("BTC");
    expect(assetForFeed(new Uint8Array(32))).toBeNull();
  });
  it("knows the DAO and mints", () => {
    expect(PROTOCOL_DAO.toBase58()).toBe("4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph");
    expect(USDC_MINTS["mainnet-beta"].toBase58()).toBe("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
  });
  it("derives stable pdas", () => {
    const m = Keypair.generate().publicKey;
    expect(configPda().equals(configPda())).toBe(true);
    expect(touchMarketPda(m).equals(touchMarketPda(m))).toBe(true);
    expect(authorityUsdcAta(USDC_MINTS.devnet).equals(marketAuthorityPda())).toBe(false);
  });
});

describe("TouchMarket decoding", () => {
  it("decodes the account layout from the IDL", () => {
    const disc = Buffer.from(BACKSTOP_IDL.accounts.find((a) => a.name === "TouchMarket")!.discriminator);
    const pm = Keypair.generate().publicKey;
    const body = Buffer.alloc(8 + 32 + 32 + 1 + 8 + 8 + 8 + 1 + 8 + 8 + 1 + 1);
    disc.copy(body);
    pm.toBuffer().copy(body, 8);
    feedIdFor("ETH").copy(body, 40);
    body.writeUInt8(1, 72);
    body.writeBigInt64LE(16_500_000_000n, 73);
    body.writeBigInt64LE(1_800_000_000n, 81);
    body.writeBigInt64LE(1_800_600_000n, 89);
    const t = decodeTouchMarket(body);
    expect(t.pmMarket.equals(pm)).toBe(true);
    expect(assetForFeed(t.feedId)).toBe("ETH");
    expect(t).toMatchObject({ direction: "up", barrierE8: 16_500_000_000n, startTs: 1_800_000_000, endTs: 1_800_600_000, touched: false, resolved: false });
  });
});

describe("pool math", () => {
  it("prices the pool like pm-AMM", () => expect(poolPrice(pool)).toBeCloseTo(0.3416, 4));

  it("maxYesFillable finds the largest fillable amount", () => {
    const max = maxYesFillable(pool, 1e15);
    expect(max).toBeGreaterThan(0);
    expect(usdcForYes(pool, max)).not.toBeNull();
    expect(usdcForYes(pool, max * 1.05)).toBeNull();
    expect(maxYesFillable(pool, 1)).toBe(1);
  });

  it("usdcForYes returns the smallest input that reaches the target", () => {
    const target = 100e6;
    const q = usdcForYes(pool, target)!;
    expect(yesForUsdc(pool, q.amountIn).tokens).toBeGreaterThanOrEqual(target);
    expect(yesForUsdc(pool, q.amountIn - 1).tokens).toBeLessThan(target);
    // cheaper than 1 USDC per token, dearer than the spot price plus fee
    expect(q.amountIn / target).toBeGreaterThan(0.3416 * 1.02);
    expect(q.amountIn / target).toBeLessThan(0.5);
  });

  it("returns null when the pool cannot supply the tokens", () => expect(usdcForYes(pool, 1e12)).toBeNull());

  it("selling is worth less than the spot value and more than nothing", () => {
    const out = usdcForSellingYes(pool, 10e6);
    expect(out).toBeGreaterThan(0);
    expect(out).toBeLessThan(10e6 * poolPrice(pool));
  });

  it("buy then sell the same tokens loses only fees and impact", () => {
    const q = usdcForYes(pool, 10e6)!;
    const back = usdcForSellingYes(pool, q.tokens);
    expect(back).toBeLessThan(q.amountIn);
    expect(back).toBeGreaterThan(q.amountIn * 0.9);
  });
});

describe("pool accrual", () => {
  it("re-accrues stale reserves to the current L_eff while keeping the price", () => {
    // Reserves stored when 360s remained (price 30%); 300s later 60s remain. i80f48 raw = value * 2^48.
    const lZero = 1_000_000;
    const lEffThen = lZero * Math.sqrt(360);
    const u = -0.5244005101;
    const Phi = (z: number) => 0.5 * (1 + erf(z / Math.SQRT2));
    const phiD = (z: number) => Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
    const y = lEffThen * (u * Phi(u) + phiD(u));
    const x = y - lEffThen * u;
    const m = {
      reserveYes: i80(x), reserveNo: i80(y), lZero: i80(lZero),
      endTs: { toNumber: () => 1000 }, lastAccrualTs: { toNumber: () => 640 }, resolved: false, winningSide: 0,
    };
    const fresh = poolAt(m as never, 940)!;
    expect(poolPrice(fresh)).toBeCloseTo(0.3, 3);
    expect(fresh.lEff).toBeCloseTo(lZero * Math.sqrt(60), 0);
    // Accrued just now: nothing to rescale.
    const same = poolAt({ ...m, lastAccrualTs: { toNumber: () => 940 } } as never, 940)!;
    expect(same.reserveYes).toBeCloseTo(x, -1);
  });
});

function erf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y;
}
function i80(v: number) {
  return (BigInt(Math.round(v)) << 48n).toString() as never; // i80f48 raw: value * 2^48
}
