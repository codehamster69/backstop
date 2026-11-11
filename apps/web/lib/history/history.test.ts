import { describe, expect, it } from "vitest";
import pmIdl from "../../../../tests/fixtures/idl/pm_amm.json";
import bsIdl from "../../../../packages/sdk/src/idl/backstop.json";
import {
  BACKSTOP_DISC,
  PAYOUT_PM_MARKET_IX,
  PAYOUT_YES_MINT_IX,
  PM_AMM_DISC,
  PM_MARKET_IX,
  PM_YES_MINT_IX,
  parseTx,
  type ParsableTx,
  type TokenBalance,
} from "./parse";
import { mergeScan, emptyCache } from "./store";
import { toCsv } from "./csv";
import { timeAgo } from "./time";
import { solscanTxUrl } from "../config";

type Ix = { name: string; discriminator: number[]; accounts: { name: string }[] };
const ixOf = (idl: { instructions: Ix[] }, name: string) => idl.instructions.find((i) => i.name === name)!;

describe("IDL drift guard", () => {
  it("discriminators match the pm-AMM and Backstop IDLs", () => {
    expect(PM_AMM_DISC.swap).toEqual(ixOf(pmIdl as never, "swap").discriminator);
    expect(PM_AMM_DISC.claim_winnings).toEqual(ixOf(pmIdl as never, "claim_winnings").discriminator);
    for (const n of ["deposit", "withdraw", "payout"] as const) expect(BACKSTOP_DISC[n]).toEqual(ixOf(bsIdl as never, n).discriminator);
  });
  it("account positions match", () => {
    for (const n of ["swap", "claim_winnings"]) {
      const names = ixOf(pmIdl as never, n).accounts.map((a) => a.name);
      expect(names[PM_MARKET_IX]).toBe("market");
      expect(names[PM_YES_MINT_IX]).toBe("yes_mint");
    }
    const p = ixOf(bsIdl as never, "payout").accounts.map((a) => a.name);
    expect(p[PAYOUT_PM_MARKET_IX]).toBe("pm_market");
    expect(p[PAYOUT_YES_MINT_IX]).toBe("yes_mint");
  });
});

const W = "Wallet1111111111111111111111111111111111111";
const USDC = "UsdcMint";
const YES = "YesMint";
const PM = "PmAmm";
const BS = "Backstop";
const ctx = { wallet: W, usdcMint: USDC, backstopProgram: BS, pmAmmProgram: PM };
const bal = (accountIndex: number, mint: string, amount: number, owner = W): TokenBalance => ({ accountIndex, mint, owner, amount: String(Math.round(amount * 1e6)) });

function tx(program: string, disc: number[], accounts: string[], pre: TokenBalance[], post: TokenBalance[], failed = false): ParsableTx {
  const keys = [W, program, ...accounts];
  return {
    signature: "sig",
    blockTime: 1_000,
    failed,
    accountKeys: keys,
    instructions: [{ programIdIndex: 1, accounts: accounts.map((_, i) => i + 2), data: Uint8Array.from([...disc, 0, 0]) }],
    preTokenBalances: pre,
    postTokenBalances: post,
  };
}
// pm-AMM accounts: signer, market, collateral_mint, yes_mint
const pmAccts = [W, "Mkt", USDC, YES];

describe("parseTx", () => {
  it("reads a buy from the wallet's balance changes", () => {
    const r = parseTx(tx(PM, PM_AMM_DISC.swap, pmAccts, [bal(10, USDC, 100)], [bal(10, USDC, 79), bal(11, YES, 50)]), ctx)!;
    expect(r).toMatchObject({ kind: "buy", market: "Mkt", tokens: 50, usdc: -21 });
    expect(r.price).toBeCloseTo(0.42);
  });
  it("reads an early sell", () => {
    const r = parseTx(tx(PM, PM_AMM_DISC.swap, pmAccts, [bal(10, USDC, 10), bal(11, YES, 50)], [bal(10, USDC, 33.18), bal(11, YES, 0)]), ctx)!;
    expect(r).toMatchObject({ kind: "sell", tokens: 50 });
    expect(r.usdc).toBeCloseTo(23.18);
    expect(r.price).toBeCloseTo(0.4636);
  });
  it("reads a claim and a lapsed claim", () => {
    const claim = parseTx(tx(PM, PM_AMM_DISC.claim_winnings, pmAccts, [bal(10, USDC, 0), bal(11, YES, 50)], [bal(10, USDC, 50), bal(11, YES, 0)]), ctx)!;
    expect(claim).toMatchObject({ kind: "claim", tokens: 50, usdc: 50 });
    const lapsed = parseTx(tx(PM, PM_AMM_DISC.claim_winnings, pmAccts, [bal(10, USDC, 5), bal(11, YES, 30)], [bal(10, USDC, 5), bal(11, YES, 0)]), ctx)!;
    expect(lapsed).toMatchObject({ kind: "lapsed", tokens: 30, usdc: 0 });
  });
  it("reads a payout at the touch, signed by the keeper", () => {
    const accts = Array.from({ length: 12 }, (_, i) => `a${i}`);
    accts[PAYOUT_PM_MARKET_IX] = "Mkt";
    accts[PAYOUT_YES_MINT_IX] = YES;
    const r = parseTx(tx(BS, BACKSTOP_DISC.payout, accts, [bal(20, USDC, 1), bal(21, YES, 40)], [bal(20, USDC, 40.8), bal(21, YES, 0)]), ctx)!;
    expect(r).toMatchObject({ kind: "claim", market: "Mkt", tokens: 40 });
    expect(r.usdc).toBeCloseTo(39.8);
  });
  it("reads vault deposits and withdrawals", () => {
    const dep = parseTx(tx(BS, BACKSTOP_DISC.deposit, ["x"], [bal(10, USDC, 500)], [bal(10, USDC, 400), bal(12, "Shares", 100)]), ctx)!;
    expect(dep).toMatchObject({ kind: "underwrite", tokens: 100, usdc: -100 });
    const wd = parseTx(tx(BS, BACKSTOP_DISC.withdraw, ["x"], [bal(10, USDC, 400), bal(12, "Shares", 100)], [bal(10, USDC, 440), bal(12, "Shares", 60)]), ctx)!;
    expect(wd).toMatchObject({ kind: "withdraw", tokens: 40, usdc: 40 });
  });
  it("ignores failed, unrelated and other wallets' balances", () => {
    expect(parseTx(tx(PM, PM_AMM_DISC.swap, pmAccts, [], [], true), ctx)).toBeNull();
    expect(parseTx(tx("Other", PM_AMM_DISC.swap, pmAccts, [], []), ctx)).toBeNull();
    // someone else's token account moved; the wallet's did not
    expect(parseTx(tx(PM, PM_AMM_DISC.swap, pmAccts, [bal(10, USDC, 100, "Other")], [bal(10, USDC, 79, "Other"), bal(11, YES, 50, "Other")]), ctx)).toBeNull();
  });
  it("counts a token account created in the same transaction from zero", () => {
    const r = parseTx(tx(PM, PM_AMM_DISC.swap, pmAccts, [bal(10, USDC, 100)], [bal(10, USDC, 90), bal(11, YES, 25)]), ctx)!;
    expect(r.tokens).toBe(25);
  });
});

describe("cache merge", () => {
  const rec = (signature: string, blockTime: number) => ({ signature, blockTime, kind: "buy" as const, market: "m", tokens: 1, usdc: -1 });
  it("adds newer rows on top, keeps the cursors and clears retried signatures", () => {
    const base = { ...emptyCache(), records: [rec("a", 100)], newest: "a", oldest: "a", failed: ["z"] };
    const next = mergeScan(base, { records: [rec("b", 200)], failed: [], attempted: ["b", "z"], newest: "b", oldest: "b", exhausted: false }, "newer");
    expect(next.records.map((r) => r.signature)).toEqual(["b", "a"]);
    expect(next).toMatchObject({ newest: "b", oldest: "a", failed: [] });
  });
  it("older scans move the oldest cursor and can finish the history", () => {
    const base = { ...emptyCache(), records: [rec("b", 200)], newest: "b", oldest: "b" };
    const next = mergeScan(base, { records: [rec("a", 100)], failed: ["q"], attempted: ["a", "q"], newest: "a", oldest: "a", exhausted: true }, "older");
    expect(next).toMatchObject({ newest: "b", oldest: "a", exhausted: true, failed: ["q"] });
  });
});

describe("helpers", () => {
  it("builds the Solscan link for the cluster", () => {
    expect(solscanTxUrl("S", "devnet")).toBe("https://solscan.io/tx/S?cluster=devnet");
    expect(solscanTxUrl("S", "mainnet-beta")).toBe("https://solscan.io/tx/S");
  });
  it("formats relative time", () => {
    expect(timeAgo(1000, 1000 + 14 * 60)).toBe("14m ago");
    expect(timeAgo(1000, 1010)).toBe("just now");
    expect(timeAgo(1000, 1000 + 7200)).toBe("2h ago");
  });
  it("escapes CSV fields", () => {
    const csv = toCsv([{ record: { signature: "s", blockTime: 0, kind: "buy", tokens: 2, usdc: -1, price: 0.5 }, action: "Buy Cover", market: 'SOL "x", y', url: "u" }]);
    expect(csv.split("\n")[1]).toContain('"SOL ""x"", y"');
  });
});
