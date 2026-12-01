import { describe, expect, it } from "vitest";
import { Keypair, Transaction, SystemProgram, PublicKey } from "@solana/web3.js";
import type { CoverQuote, TouchMarketView } from "@backstop/core";
import { buildActionGet, buildCoverTransaction, parseAmount, parseDailySlug, resolveDaily, DEVNET_CHAIN, actionHeaders } from "./coverAction";

const NOW = 1_800_000_000;
const mk = (barrier: number, endTs: number, over: Partial<TouchMarketView> = {}): TouchMarketView => ({
  address: `m${barrier}-${endTs}`, pmMarket: "pm", asset: "SOL", direction: "down", barrier, startTs: NOW - 1000, endTs,
  touched: false, resolved: false, yesPrice: 0.2, liquidityUsd: 100, ...over,
});

describe("daily slugs", () => {
  it("parses and rejects", () => {
    expect(parseDailySlug("sol-daily-10x-long")).toEqual({ asset: "SOL", leverage: 10, side: "long" });
    expect(parseDailySlug("btc-daily-5x-short")?.side).toBe("short");
    expect(parseDailySlug("sol-daily-1x-long")).toBeNull();
    expect(parseDailySlug("garbage")).toBeNull();
  });
  it("picks the nearest line beyond liquidation among next-day markets", () => {
    const ms = [mk(85, NOW + 20_000), mk(90, NOW + 20_000), mk(95, NOW + 20_000), mk(90, NOW + 100), mk(90, NOW + 20_000, { liquidityUsd: 0 })];
    // spot 100, 10x long -> liq 90: barrier 90 qualifies (>= liq), 85 does not; short-lead and empty ones are skipped
    expect(resolveDaily({ asset: "SOL", leverage: 10, side: "long" }, ms, 100, NOW)?.address).toBe(`m90-${NOW + 20_000}`);
    expect(resolveDaily({ asset: "SOL", leverage: 10, side: "long" }, [mk(80, NOW + 20_000)], 100, NOW)).toBeNull();
  });
});

describe("amount", () => {
  it("validates", () => {
    expect(parseAmount("25")).toBe(25);
    expect(parseAmount("10.456")).toBe(10.46);
    expect(parseAmount("0.5")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount(null)).toBeNull();
  });
});

describe("GET metadata", () => {
  it("lists priced sizes inside depth, plus a custom field", () => {
    const g = buildActionGet({ origin: "https://x.test", key: "abc", market: mk(90, NOW + 20_000), sizes: [{ size: 10, premium: 2.1 }, { size: 50, premium: 11 }, { size: 100, premium: null }], maxCover: 60 });
    expect(g.type).toBe("action");
    expect(g.icon).toBe("https://x.test/c/abc/opengraph-image");
    expect(g.links.actions.map((a) => a.href)).toEqual(["https://x.test/api/actions/cover/abc?amount=10", "https://x.test/api/actions/cover/abc?amount=50", "https://x.test/api/actions/cover/abc?amount={amount}"]);
    expect(g.links.actions[2]!.parameters![0]).toMatchObject({ name: "amount", type: "number", max: 60 });
    expect(g.description).toContain("touches".length ? "touches" : "");
  });
  it("sets spec headers", () => {
    const h = actionHeaders();
    expect(h["X-Blockchain-Ids"]).toBe(DEVNET_CHAIN);
    expect(h["Access-Control-Allow-Origin"]).toBe("*");
  });
});

describe("POST transaction", () => {
  it("is the buy instructions, fee paid by the buyer, unsigned", async () => {
    const account = Keypair.generate().publicKey;
    const ix = SystemProgram.transfer({ fromPubkey: account, toPubkey: PublicKey.default, lamports: 1 });
    const calls: unknown[] = [];
    const client = {
      quoteCover: async (market: TouchMarketView, tokens: number): Promise<CoverQuote> => ({ market, tokens, premiumUsd: 2, avgPrice: 0.2, priceImpact: 0 }),
      buyCoverInstructions: async (...a: unknown[]) => { calls.push(a); return [ix]; },
    };
    const { transaction, quote } = await buildCoverTransaction(client, mk(90, NOW + 20_000), 10, account, { blockhash: "11111111111111111111111111111111", lastValidBlockHeight: 1 });
    const tx = Transaction.from(Buffer.from(transaction, "base64"));
    expect(tx.feePayer?.toBase58()).toBe(account.toBase58());
    expect(tx.instructions).toHaveLength(1);
    expect(tx.instructions[0]!.data.equals(ix.data)).toBe(true);
    expect(tx.signatures.every((s) => s.signature === null)).toBe(true);
    expect(quote.tokens).toBe(10);
    expect(calls[0]).toMatchObject([{ tokens: 10 }, 100, { autoPayout: true }]);
  });
});
