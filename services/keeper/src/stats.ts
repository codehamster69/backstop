// FN02: live "proof" numbers for the site's /proof page. A background job counts what happened on chain since the
// hackathon opened (swaps, plans, renewals, touches, payouts) from transaction history and serves it at GET /stats.
// The "before" block is never recomputed: it comes from docs/stats-before.json, written once by a full run of
// scripts/stats.ts. Counting code is shared with that script (`@backstop/sdk/usage`).
import fs from "node:fs";
import path from "node:path";
import { Connection, type PublicKey } from "@solana/web3.js";
import { BACKSTOP_PROGRAM_ID, BackstopClient, PM_AMM_PROGRAM_ID, readOnlyWallet } from "@backstop/sdk";
import {
  loadActivityCache,
  loadFactsCache,
  saveFactsCache,
  scanBackstopActivity,
  scanUsage,
  summarizeActivity,
  summarizeEvents,
  type ActivityCounts,
  type ActivityEvent,
  type UsageEvent,
  type WindowUsage,
} from "@backstop/sdk/usage";
import { isUnavailable } from "./hermes.js";
import { OnChainPrices } from "./prices.js";
import type { Asset, Logger, PriceSource } from "./types.js";

const TREASURY = "AQyooiXua88P6PH1VhLm1FVfpzgUTBTFS3RZmSER8yZj"; // trial faucet treasury
const ADMIN = "EXFuUdWadRvT777xukKf3iiLuAG128owdti7qVD26NEH"; // deployer / admin
export const STATS_EVERY_SECS = 30 * 60;
const RECENT = 10;

export interface RecentItem {
  sig: string;
  at: number | null;
  /** Short form of the wallet that signed; the full address is never needed on the page. */
  wallet: string;
  ours: boolean;
  usd?: number;
}

export interface AssetStatus {
  asset: Asset;
  status: "live" | "paused";
  source: string | null;
  /** Seconds since the price was published, when live. */
  ageSecs: number | null;
  /** Why it is paused, in the keeper's own words. */
  reason: string | null;
}

/** Window numbers (during): what the chain shows since the window opened. */
export interface DuringBlock extends WindowUsage, ActivityCounts {
  markets: number;
  touchesPaid: number;
}

/** The "before" block, as written by the full run in docs/stats-before.json (only these fields exist for it). */
export type BeforeBlock = Partial<WindowUsage> & { markets?: number; touchesPaid?: number };

export interface StatsReport {
  asOf: number;
  /** ISO time that splits "before" and "during". */
  since: string;
  /** Window numbers for the hackathon; before is read from file, never recomputed. */
  before: BeforeBlock | null;
  beforeWrittenAt: string | null;
  during: DuringBlock;
  vault: { tvlUsd: number; state: string; epoch: number } | null;
  recent: Record<"swaps" | "plans" | "renewals" | "touches" | "payouts" | "claims", RecentItem[]>;
  assets: AssetStatus[];
  cluster: string;
  programId: string;
  notes: string[];
}

export interface StatsOptions {
  conn: Connection;
  client: BackstopClient;
  ours: Set<string>;
  beforeFile: string;
  cacheDir: string;
  now: () => number;
  log: Logger;
  assets: () => Promise<AssetStatus[]>;
  pmAmm?: PublicKey;
}

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

/** Own wallets: deployer, faucet treasury, the keeper, docs/self-wallets.txt and SELF_WALLETS. */
export function loadOurWallets(docsDir: string, keeper: string | undefined, extra = process.env.SELF_WALLETS ?? ""): Set<string> {
  const ours = new Set<string>([TREASURY, ADMIN, ...extra.split(",").map((s) => s.trim()).filter(Boolean)]);
  if (keeper) ours.add(keeper);
  const f = path.join(docsDir, "self-wallets.txt");
  if (fs.existsSync(f))
    for (const l of fs.readFileSync(f, "utf8").split("\n")) {
      const a = l.split("#")[0]!.trim();
      if (a) ours.add(a);
    }
  return ours;
}

export function readBefore(file: string): { since: string; before: BeforeBlock; writtenAt: string | null } | null {
  try {
    const j = JSON.parse(fs.readFileSync(file, "utf8")) as { since: string; writtenAt?: string; before: BeforeBlock };
    return { since: j.since, before: j.before, writtenAt: j.writtenAt ?? null };
  } catch {
    return null;
  }
}

const newestFirst = <T extends { at: number | null }>(xs: T[]) => [...xs].sort((a, b) => (b.at ?? 0) - (a.at ?? 0));

/** Pure: builds the "recent" lists from the events of the window. */
export function recentOf(swaps: UsageEvent[], acts: ActivityEvent[], ours: Set<string>, sinceTs: number): StatsReport["recent"] {
  const inWindow = <T extends { at: number | null }>(xs: T[]) => xs.filter((e) => e.at !== null && e.at >= sinceTs);
  const item = (e: { sig: string; at: number | null; signer: string }, usd?: number): RecentItem => ({
    sig: e.sig,
    at: e.at,
    wallet: short(e.signer),
    ours: ours.has(e.signer),
    ...(usd === undefined ? {} : { usd }),
  });
  const top = <T extends { at: number | null }>(xs: T[], f: (e: T) => RecentItem) => newestFirst(inWindow(xs)).slice(0, RECENT).map(f);
  const act = (name: string) => acts.filter((e) => e.name === name);
  return {
    swaps: top(swaps.filter((e) => e.kind === "swap"), (e) => item(e, Math.round((e.usdcLeg / 1e6) * 100) / 100)),
    claims: top(swaps.filter((e) => e.kind === "claim"), (e) => item(e, e.claimUsd)),
    plans: top(act("open_plan"), (e) => item(e)),
    renewals: top(act("renew_cover"), (e) => item(e)),
    touches: top(act("record_touch"), (e) => item(e)),
    payouts: top([...act("payout"), ...act("payout_plan")], (e) => item(e, e.amountUsd)),
  };
}

export class StatsService {
  private report: StatsReport | null = null;
  private running: Promise<void> | null = null;
  private lastTryAt = 0;
  private readonly reportFile: string;
  private readonly factsFile: string;
  private readonly actFile: string;

  constructor(private readonly o: StatsOptions) {
    this.reportFile = path.join(o.cacheDir, "stats.json");
    this.factsFile = path.join(o.cacheDir, "stats-cache.json");
    this.actFile = path.join(o.cacheDir, "stats-activity-cache.json");
    // The last report survives a restart; its asOf time stays truthful.
    try {
      this.report = JSON.parse(fs.readFileSync(this.reportFile, "utf8")) as StatsReport;
    } catch {
      /* none yet */
    }
  }

  latest(): StatsReport | null {
    return this.report;
  }

  /** True when a refresh should start now. A failed try is retried after 5 minutes, a good one after 30. */
  due(now: number): boolean {
    if (this.running) return false;
    const age = this.report ? now - this.report.asOf : Infinity;
    return age >= STATS_EVERY_SECS && now - this.lastTryAt >= 300;
  }

  /** Starts a refresh in the background (never throws, never awaited by the tick). */
  start(): void {
    if (this.running) return;
    this.lastTryAt = this.o.now();
    this.running = this.refresh()
      .catch((e) => this.o.log.warn("stats refresh failed", { error: e instanceof Error ? e.message : String(e) }))
      .finally(() => (this.running = null));
  }

  async refresh(): Promise<void> {
    const { conn, client, ours, log } = this.o;
    const before = readBefore(this.o.beforeFile);
    if (!before) throw new Error(`${this.o.beforeFile} not found: the "before" block is read from it, never recomputed`);
    const sinceTs = Math.floor(Date.parse(before.since) / 1000);
    if (Number.isNaN(sinceTs)) throw new Error("stats-before.json has no valid 'since'");
    fs.mkdirSync(this.o.cacheDir, { recursive: true });
    const t0 = Date.now();
    const [markets, cfg] = await Promise.all([client.fetchTouchMarkets(), client.fetchConfig()]);
    const loaded = loadFactsCache(this.factsFile) + loadActivityCache(this.actFile);
    const u = await scanUsage({
      sinceTs,
      conn,
      backstopProgram: BACKSTOP_PROGRAM_ID,
      pmAmmProgram: this.o.pmAmm ?? PM_AMM_PROGRAM_ID,
      collateralMint: cfg.collateralMint.toBase58(),
      markets: markets.map((m) => ({ pmMarket: m.pmMarket, touchMarket: m.address, resolved: m.resolved, touched: m.touched })),
      ours,
    });
    saveFactsCache(this.factsFile);
    const acts = await scanBackstopActivity({ conn, backstopProgram: BACKSTOP_PROGRAM_ID, sinceTs, cacheFile: this.actFile });
    const ev = u.events ?? [];
    const w = summarizeEvents(ev, ours, sinceTs, null);
    const during: DuringBlock = {
      ...w,
      ...summarizeActivity(acts, sinceTs, null),
      markets: markets.filter((m) => m.startTs >= sinceTs).length,
      touchesPaid: w.claims,
    };
    let vault: StatsReport["vault"] = null;
    try {
      const v = await client.fetchVault();
      vault = { tvlUsd: Math.round(v.tvlUsd * 100) / 100, state: v.state, epoch: v.epoch };
    } catch (e) {
      log.warn("stats: vault not read", { error: String(e).slice(0, 80) });
    }
    const assets = await this.o.assets().catch(() => []);
    this.report = {
      asOf: this.o.now(),
      since: before.since,
      before: before.before,
      beforeWrittenAt: before.writtenAt,
      during,
      vault,
      recent: recentOf(ev, acts, ours, sinceTs),
      assets,
      cluster: "devnet",
      programId: BACKSTOP_PROGRAM_ID.toBase58(),
      notes: [
        "Devnet collateral is mock USDC: every dollar figure is test money.",
        '"Before" is a fixed block written by a full run on Dec 2; it is never recomputed and never added to "during".',
        '"Not ours" means a wallet that is not listed in docs/self-wallets.txt; devnet wallets are unverified people.',
      ],
    };
    fs.writeFileSync(`${this.reportFile}.tmp`, JSON.stringify(this.report));
    fs.renameSync(`${this.reportFile}.tmp`, this.reportFile);
    log.info("stats refreshed", { ms: Date.now() - t0, swaps: during.swaps, cachedTx: loaded });
  }
}

/** Per-asset price status for the proof page, using the keeper's own price sources. */
export function assetStatuses(prices: PriceSource, assets: Asset[], now: () => number): () => Promise<AssetStatus[]> {
  return async () =>
    Promise.all(
      assets.map(async (asset): Promise<AssetStatus> => {
        try {
          const p = await prices.latest(asset);
          return { asset, status: "live", source: p.source ?? null, ageSecs: Math.max(0, now() - p.publishTime), reason: null };
        } catch (e) {
          const m = e instanceof Error ? e.message : String(e);
          const reason = /no sponsored/.test(m) ? "no price feed on devnet" : /s old/.test(m) ? "the free on-chain feed is stale" : isUnavailable(e) ? "no free price source" : "price lookup failed";
          return { asset, status: "paused", source: null, ageSecs: null, reason };
        }
      }),
    );
}

/** Builds the stats service from the environment; null when disabled or not on devnet. */
export function statsFromEnv(
  env: Record<string, string | undefined>,
  deps: { prices: PriceSource; assets: Asset[]; walletAddress?: string; now: () => number; log: Logger },
): StatsService | null {
  if (env.STATS_ENABLED === "0" || env.NEXT_PUBLIC_CLUSTER === "mainnet-beta") return null;
  // History needs the public devnet RPC: OrbitFlare's plan has none, so this does not use the failover list.
  const conn = new Connection(env.STATS_RPC_URL || "https://api.devnet.solana.com", "confirmed");
  const client = new BackstopClient(conn, readOnlyWallet(BACKSTOP_PROGRAM_ID) as never, { cluster: "devnet" });
  const docsDir = env.DOCS_DIR || path.resolve(process.cwd(), "docs");
  const dataDir = env.STATS_DIR || (env.UPTIME_FILE ? path.dirname(env.UPTIME_FILE) : path.resolve(process.cwd(), ".stats"));
  return new StatsService({
    conn,
    client,
    ours: loadOurWallets(docsDir, deps.walletAddress),
    beforeFile: path.join(docsDir, "stats-before.json"),
    cacheDir: dataDir,
    now: deps.now,
    log: deps.log,
    // The page shows the sponsored feed's real age: "live" up to 5 minutes, not the keeper's stricter 75 s market-creation limit,
    // which flickers when the feed updates about once a minute.
    assets: assetStatuses(
      new OnChainPrices(async (k) => {
        const info = await conn.getAccountInfo(k, "confirmed");
        return info && { owner: info.owner, data: info.data };
      }, deps.now, 300),
      deps.assets,
      deps.now,
    ),
  });
}
