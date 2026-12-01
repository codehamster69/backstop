import { describe, expect, it } from "vitest";
import { FEED_HEX } from "./hermes.js";
import { FallbackPrices, parsePushAccount, pushAccount } from "./push.js";

function account(feedHex: string, price: bigint, expo: number, t: bigint, level = 1) {
  const b = Buffer.alloc(134);
  b[40] = level;
  Buffer.from(feedHex, "hex").copy(b, 41);
  b.writeBigInt64LE(price, 73);
  b.writeInt32LE(expo, 89);
  b.writeBigInt64LE(t, 93);
  return b;
}

describe("push feed", () => {
  it("derives the sponsored SOL account", () => {
    expect(pushAccount("SOL").toBase58()).toBe("7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE");
  });
  it("decodes price and publish time", () => {
    const r = parsePushAccount("SOL", account(FEED_HEX.SOL, 15_012_345_678n, -8, 1_796_000_000n));
    expect(r.price).toBeCloseTo(150.12345678, 6);
    expect(r.publishTime).toBe(1_796_000_000);
  });
  it("rejects partial verification and wrong feed", () => {
    expect(() => parsePushAccount("SOL", account(FEED_HEX.SOL, 1n, -8, 1n, 0))).toThrow(/Full/);
    expect(() => parsePushAccount("SOL", account(FEED_HEX.BTC, 1n, -8, 1n))).toThrow(/feed id/);
  });
  it("falls back only when the primary throws", async () => {
    const ok = { base64: "x", price: 1, publishTime: 1 };
    const fb = { base64: "push:y", price: 2, publishTime: 2 };
    const bad = { latest: async () => { throw new Error("403"); }, at: async () => null };
    const good = { latest: async () => ok, at: async () => ok };
    const fallback = { latest: async () => fb, at: async () => null };
    expect((await new FallbackPrices(bad, fallback).latest("SOL")).base64).toBe("push:y");
    expect((await new FallbackPrices(good, fallback).latest("SOL")).base64).toBe("x");
  });
});
