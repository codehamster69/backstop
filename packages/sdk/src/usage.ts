// On-chain usage of Backstop, read from transaction history. Server or script only (it walks many transactions).
// Shared by /api/proof (the landing proof panel) and scripts/stats.ts (submission numbers), so both agree.
// Dependency-light on purpose: only @solana/web3.js, program ids come in as arguments.

import { createHash } from "node:crypto";
import fs from "node:fs";
import { Connection, PublicKey } from "@solana/web3.js";

const USDC = 1e6;
const disc = (name: string) => createHash("sha256").update(`global:${name}`).digest().subarray(0, 8);
const SWAP = disc("swap");
const CLAIM = disc("claim_winnings");
const RESOLVE = disc("resolve");

export interface UsageMarket {
  /** pm-AMM market account (swaps and claims touch it). */
  pmMarket: string;
  /** Backstop TouchMarket PDA (the resolve transaction touches it). */
  touchMarket: string;
  resolved: boolean;
  touched: boolean;
}

export interface UsageInput {
  conn: Connection;
  backstopProgram: PublicKey;
  pmAmmProgram: PublicKey;
  collateralMint: string;
  markets: UsageMarket[];
  /** Wallets run by the project (admin, keeper, test traders). Everyone else counts as outside. */
  ours: Set<string>;
  /** Unix seconds. When set, only transactions at or after it are read (incremental "during" scan); resolve lookups are skipped. */
  sinceTs?: number;
}

export interface Usage {
  /** pm-AMM swaps: buys are USDC to YES/NO, sells are YES/NO to USDC. */
  swaps: number;
  buys: number;
  sells: number;
  /** USDC leg of every swap, fee included. */
  volumeUsd: number;
  feesUsd: number;
  creatorFeesUsd: number;
  wallets: number;
  outsideWallets: number;
  /** Per signer: swaps, buys and USDC volume, for the traction log. */
  byWallet?: Record<string, { swaps: number; buys: number; volumeUsd: number; ours: boolean }>;
  outsideSwaps: number;
  /** Claims on markets that resolved YES: count and USDC received by the claimants. */
  claims: number;
  paidUsd: number;
  /** Resolve transaction per TouchMarket address, where one was found. */
  resolveSigs: Record<string, string>;
  asOf: string;
  /** Every swap and claim with its block time, for time-split reports. */
  events?: UsageEvent[];
}

/** One swap or claim with its block time (unix seconds, null if the node has none). Lets stats split by time. */
export interface UsageEvent {
  sig: string;
  at: number | null;
  signer: string;
  kind: "swap" | "claim";
  usdcLeg: number; // raw 6-decimal units, swaps only
  buy: boolean;
  claimUsd: number; // claims only
}

/** Figures for one time window, counted the same way as the whole-history `Usage`. */
export interface WindowUsage {
  swaps: number;
  buys: number;
  sells: number;
  volumeUsd: number;
  feesUsd: number;
  wallets: number;
  ourWallets: number;
  outsideWallets: number;
  swapsExcludingOurs: number;
  claims: number;
  claimedUsd: number;
}

/**
 * Pure: summarize events with `from <= at < to` (unix seconds). Events with no block time never match a bounded window,
 * so they are never silently counted as "during".
 */
export function summarizeEvents(events: UsageEvent[], ours: Set<string>, from: number | null, to: number | null): WindowUsage {
  const all = new Set<string>();
  const outside = new Set<string>();
  const mine = new Set<string>();
  const w: WindowUsage = { swaps: 0, buys: 0, sells: 0, volumeUsd: 0, feesUsd: 0, wallets: 0, ourWallets: 0, outsideWallets: 0, swapsExcludingOurs: 0, claims: 0, claimedUsd: 0 };
  let volume = 0;
  for (const e of events) {
    if ((from !== null || to !== null) && e.at === null) continue;
    if (from !== null && e.at! < from) continue;
    if (to !== null && e.at! >= to) continue;
    if (e.kind === "claim") {
      w.claims++;
      w.claimedUsd += e.claimUsd;
      continue;
    }
    w.swaps++;
    e.buy ? w.buys++ : w.sells++;
    volume += e.usdcLeg;
    all.add(e.signer);
    if (ours.has(e.signer)) mine.add(e.signer);
    else {
      outside.add(e.signer);
      w.swapsExcludingOurs++;
    }
  }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  w.volumeUsd = r2(volume / USDC);
  w.feesUsd = r2((volume * 0.02) / USDC);
  w.claimedUsd = r2(w.claimedUsd);
  w.wallets = all.size;
  w.ourWallets = mine.size;
  w.outsideWallets = outside.size;
  return w;
}

interface TxFacts {
  at: number | null;
  signer: string;
  swaps: { usdcLeg: number; buy: boolean }[];
  claimUsd: number | null; // null: not a claim
  resolve: boolean;
}

const factsCache = new Map<string, TxFacts | null>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Exponential backoff (1.2s, 2.4s ... capped at 20s) so a rate-limited public RPC slows the scan instead of killing it.
async function retry<T>(f: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await f();
    } catch (e) {
      if (i >= 8) throw e;
      await sleep(Math.min(20_000, 1200 * 2 ** i));
    }
  }
}

/** Transactions never change once confirmed, so facts can be kept on disk and a daily run only fetches new ones. */
let autosaveFile: string | null = null;
export function loadFactsCache(file: string): number {
  autosaveFile = file; // saved every 25 new transactions, so a run killed by a rate limit or timeout keeps its progress
  if (!fs.existsSync(file)) return 0;
  const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, TxFacts | null>;
  for (const [k, v] of Object.entries(raw)) factsCache.set(k, v);
  return factsCache.size;
}
export function saveFactsCache(file: string): void {
  fs.writeFileSync(file, JSON.stringify(Object.fromEntries(factsCache)));
}

async function allSignatures(conn: Connection, address: string, sinceTs?: number): Promise<string[]> {
  const out: string[] = [];
  let before: string | undefined;
  for (;;) {
    const page = await retry(() => conn.getSignaturesForAddress(new PublicKey(address), { before, limit: 100 }));
    if (!page.length) break;
    for (const s of page) if (!s.err && (sinceTs === undefined || s.blockTime == null || s.blockTime >= sinceTs)) out.push(s.signature);
    before = page[page.length - 1]!.signature;
    if (page.length < 100) break;
    // Newest first: once the oldest signature on the page is before the cut-off, nothing older is needed.
    const oldest = page[page.length - 1]!.blockTime;
    if (sinceTs !== undefined && oldest != null && oldest < sinceTs) break;
  }
  return out;
}

async function factsOf(i: UsageInput, sig: string): Promise<TxFacts | null> {
  if (factsCache.has(sig)) return factsCache.get(sig)!;
  const tx = await retry(() => i.conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }));
  if (!tx?.meta || tx.meta.err) {
    factsCache.set(sig, null);
    return null;
  }
  const msg = tx.transaction.message;
  const keys = msg.getAccountKeys({ accountKeysFromLookups: tx.meta.loadedAddresses }).keySegments().flat();
  const signer = keys[0]!.toBase58();
  const facts: TxFacts = { at: tx.blockTime ?? null, signer, swaps: [], claimUsd: null, resolve: false };
  const bal = (arr: typeof tx.meta.postTokenBalances, idx: number) => Number(arr?.find((b) => b.accountIndex === idx)?.uiTokenAmount.amount ?? 0);
  for (const ix of msg.compiledInstructions) {
    const program = keys[ix.programIdIndex]!;
    const data = Buffer.from(ix.data);
    if (program.equals(i.backstopProgram) && data.subarray(0, 8).equals(RESOLVE)) facts.resolve = true;
    if (!program.equals(i.pmAmmProgram) || data.length < 8) continue;
    if (data.subarray(0, 8).equals(SWAP) && data.length >= 17) {
      const dir = data[8]!; // 0 UsdcToYes, 1 UsdcToNo, 2 YesToUsdc, 3 NoToUsdc, 4 YesToNo, 5 NoToYes
      if (dir > 3) continue; // YES<->NO swaps have no USDC leg
      let usdcLeg = 0;
      if (dir <= 1) usdcLeg = Number(data.readBigUInt64LE(9));
      else {
        // The DAO takes 1% of the USDC leg; its balance change recovers the size of the sale.
        const daoIdx = ix.accountKeyIndexes[8]!;
        usdcLeg = (bal(tx.meta.postTokenBalances, daoIdx) - bal(tx.meta.preTokenBalances, daoIdx)) * 100;
      }
      facts.swaps.push({ usdcLeg, buy: dir <= 1 });
    } else if (data.subarray(0, 8).equals(CLAIM)) {
      let got = 0;
      for (const post of tx.meta.postTokenBalances ?? []) {
        if (post.mint !== i.collateralMint || post.owner !== signer) continue;
        const pre = tx.meta.preTokenBalances?.find((b) => b.accountIndex === post.accountIndex);
        got += Number(post.uiTokenAmount.amount) - Number(pre?.uiTokenAmount.amount ?? 0);
      }
      facts.claimUsd = Math.max(0, got) / USDC;
    }
  }
  factsCache.set(sig, facts);
  if (autosaveFile && factsCache.size % 25 === 0) saveFactsCache(autosaveFile);
  return facts;
}

export async function scanUsage(i: UsageInput): Promise<Usage> {
  const wallets = new Set<string>();
  const outside = new Set<string>();
  const seen = new Set<string>();
  const u: Usage = {
    swaps: 0, buys: 0, sells: 0, volumeUsd: 0, feesUsd: 0, creatorFeesUsd: 0,
    wallets: 0, outsideWallets: 0, outsideSwaps: 0, claims: 0, paidUsd: 0, resolveSigs: {}, asOf: new Date().toISOString(),
  };
  let volume = 0;
  const events: UsageEvent[] = [];
  const byWallet: NonNullable<Usage["byWallet"]> = {};
  for (const m of i.markets) {
    for (const sig of await allSignatures(i.conn, m.pmMarket, i.sinceTs)) {
      if (seen.has(sig)) continue;
      seen.add(sig);
      const f = await factsOf(i, sig);
      if (!f) continue;
      for (const s of f.swaps) {
        u.swaps++;
        s.buy ? u.buys++ : u.sells++;
        events.push({ sig, at: f.at, signer: f.signer, kind: "swap", usdcLeg: s.usdcLeg, buy: s.buy, claimUsd: 0 });
        volume += s.usdcLeg;
        wallets.add(f.signer);
        const w = (byWallet[f.signer] ??= { swaps: 0, buys: 0, volumeUsd: 0, ours: i.ours.has(f.signer) });
        w.swaps++;
        if (s.buy) w.buys++;
        w.volumeUsd += s.usdcLeg / USDC;
        if (!i.ours.has(f.signer)) {
          outside.add(f.signer);
          u.outsideSwaps++;
        }
      }
      if (f.claimUsd !== null && m.touched) {
        u.claims++;
        u.paidUsd += f.claimUsd;
        events.push({ sig, at: f.at, signer: f.signer, kind: "claim", usdcLeg: 0, buy: false, claimUsd: f.claimUsd });
      }
    }
    if (m.resolved && i.sinceTs === undefined) {
      for (const sig of (await allSignatures(i.conn, m.touchMarket)).slice(0, 25)) {
        const f = await factsOf(i, sig);
        if (f?.resolve) {
          u.resolveSigs[m.touchMarket] = sig;
          break;
        }
      }
    }
  }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  u.volumeUsd = r2(volume / USDC);
  u.feesUsd = r2((volume * 0.02) / USDC);
  u.creatorFeesUsd = r2((volume * 0.01) / USDC);
  u.paidUsd = r2(u.paidUsd);
  u.wallets = wallets.size;
  u.outsideWallets = outside.size;
  for (const w of Object.values(byWallet)) w.volumeUsd = r2(w.volumeUsd);
  u.byWallet = byWallet;
  u.events = events;
  return u;
}

// ---- Backstop program activity (FN02): plans opened, renewals, touches recorded, instant payouts ----

const BACKSTOP_IX = ["open_plan", "renew_cover", "record_touch", "payout", "payout_plan", "collect_payout", "create_touch_market"] as const;
export type BackstopIxName = (typeof BACKSTOP_IX)[number];
const BACKSTOP_DISC = new Map(BACKSTOP_IX.map((n) => [disc(n).toString("hex"), n] as const));

/** One Backstop instruction found in a confirmed transaction. `amountUsd` is set for payouts. */
export interface ActivityEvent {
  sig: string;
  at: number | null;
  signer: string;
  name: BackstopIxName;
  amountUsd: number;
}

interface ActFacts {
  at: number | null;
  signer: string;
  ixs: { name: BackstopIxName; amountUsd: number }[];
}
const actCache = new Map<string, ActFacts | null>();

export function loadActivityCache(file: string): number {
  if (!fs.existsSync(file)) return 0;
  try {
    for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, ActFacts | null>)) actCache.set(k, v);
  } catch {
    /* a torn cache file is rebuilt */
  }
  return actCache.size;
}
export function saveActivityCache(file: string): void {
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(Object.fromEntries(actCache)));
  fs.renameSync(`${file}.tmp`, file);
}

/**
 * Walks the Backstop program's own transaction history from `sinceTs` on and lists the instructions in
 * BACKSTOP_IX. Facts per transaction are cached (transactions never change), so a refresh only reads new ones.
 */
export async function scanBackstopActivity(i: { conn: Connection; backstopProgram: PublicKey; sinceTs: number; cacheFile?: string }): Promise<ActivityEvent[]> {
  const out: ActivityEvent[] = [];
  let fresh = 0;
  for (const sig of await allSignatures(i.conn, i.backstopProgram.toBase58(), i.sinceTs)) {
    let f = actCache.get(sig);
    if (f === undefined) {
      const tx = await retry(() => i.conn.getTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }));
      if (!tx?.meta || tx.meta.err) f = null;
      else {
        const msg = tx.transaction.message;
        const keys = msg.getAccountKeys({ accountKeysFromLookups: tx.meta.loadedAddresses }).keySegments().flat();
        f = { at: tx.blockTime ?? null, signer: keys[0]!.toBase58(), ixs: [] };
        for (const ix of msg.compiledInstructions) {
          if (!keys[ix.programIdIndex]!.equals(i.backstopProgram)) continue;
          const data = Buffer.from(ix.data);
          const name = BACKSTOP_DISC.get(data.subarray(0, 8).toString("hex"));
          if (!name) continue;
          // payout and payout_plan carry the amount of YES paid out (1 YES = 1 USDC) as a u64 right after the discriminator.
          const amountUsd = (name === "payout" || name === "payout_plan") && data.length >= 16 ? Number(data.readBigUInt64LE(8)) / USDC : 0;
          f.ixs.push({ name, amountUsd });
        }
      }
      actCache.set(sig, f);
      if (i.cacheFile && ++fresh % 25 === 0) saveActivityCache(i.cacheFile);
    }
    if (!f) continue;
    for (const x of f.ixs) out.push({ sig, at: f.at, signer: f.signer, name: x.name, amountUsd: x.amountUsd });
  }
  if (i.cacheFile && fresh) saveActivityCache(i.cacheFile);
  return out;
}

export interface ActivityCounts {
  plansOpened: number;
  renewals: number;
  touchesRecorded: number;
  /** payout + payout_plan instructions (instant payout at the touch) and their USDC. */
  instantPayouts: number;
  instantPayoutUsd: number;
}

/** Pure: counts activity events with `from <= at < to`. Events without a block time never match a bounded window. */
export function summarizeActivity(events: ActivityEvent[], from: number | null, to: number | null): ActivityCounts {
  const c: ActivityCounts = { plansOpened: 0, renewals: 0, touchesRecorded: 0, instantPayouts: 0, instantPayoutUsd: 0 };
  for (const e of events) {
    if ((from !== null || to !== null) && e.at === null) continue;
    if (from !== null && e.at! < from) continue;
    if (to !== null && e.at! >= to) continue;
    if (e.name === "open_plan") c.plansOpened++;
    else if (e.name === "renew_cover") c.renewals++;
    else if (e.name === "record_touch") c.touchesRecorded++;
    else if (e.name === "payout" || e.name === "payout_plan") {
      c.instantPayouts++;
      c.instantPayoutUsd += e.amountUsd;
    }
  }
  c.instantPayoutUsd = Math.round(c.instantPayoutUsd * 100) / 100;
  return c;
}
