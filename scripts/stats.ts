// Usage numbers pulled from chain for the submission docs (WP12). Read only.
//   pnpm --filter @backstop/scripts stats [--json]
// Env: RPC_URL (devnet, default public), MAINNET_RPC_URL (default public mainnet), SELF_WALLETS (extra comma list).
// Reports devnet (where Backstop is deployed) and checks mainnet for the program account.
// Every figure in README.md, docs/why-pm-amm.md and docs/submission-form.md must come from this output.
import { BackstopClient, BACKSTOP_PROGRAM_ID, PM_AMM_PROGRAM_ID } from "@backstop/sdk";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import fs from "node:fs";
import { loadFactsCache, saveFactsCache, scanUsage, summarizeEvents, type WindowUsage } from "../apps/web/lib/usage.js";

const DEVNET_URL = process.env.RPC_URL ?? "https://api.devnet.solana.com";
const MAINNET_URL = process.env.MAINNET_RPC_URL ?? "https://api.mainnet-beta.solana.com";
const DEPLOY_JSON = `${process.env.DEPLOY_DIR ?? "/mnt/project-files/backstop/deploy"}/devnet.json`;
const AS_JSON = process.argv.includes("--json");
// Hackathon window opened Dec 1 2026 13:30 UTC. Override with --since <ISO time>; everything before it is "before", the rest "during".
const DEFAULT_SINCE = "2026-12-01T13:30:00Z";
const sinceArg = process.argv.indexOf("--since");
const SINCE_ISO = sinceArg > 0 ? process.argv[sinceArg + 1]! : DEFAULT_SINCE;
const SINCE_MS = Date.parse(SINCE_ISO);
if (Number.isNaN(SINCE_MS)) throw new Error(`--since needs an ISO time, got "${SINCE_ISO}"`);
const SINCE = Math.floor(SINCE_MS / 1000);
// Incremental mode for daily runs: read only transactions from --since on and take the (final) "before" block from a file
// written once by a full run with --write-before. Facts of every transaction read are cached on disk (STATS_CACHE).
//   full run (once, slow):   stats --write-before docs/stats-before.json
//   daily run (fast):        stats --during-only
const DURING_ONLY = process.argv.includes("--during-only");
const argOf = (f: string) => {
  const k = process.argv.indexOf(f);
  return k > 0 ? process.argv[k + 1] : undefined;
};
// pnpm runs scripts from scripts/, so relative paths are resolved against where the command was typed (INIT_CWD).
const fromCwd = (f: string) => (f.startsWith("/") ? f : `${process.env.INIT_CWD ?? process.cwd()}/${f}`);
const BEFORE_FILE = fromCwd(argOf("--write-before") ?? argOf("--before-file") ?? new URL("../docs/stats-before.json", import.meta.url).pathname);
const WRITE_BEFORE = process.argv.includes("--write-before");
const CACHE_FILE = process.env.STATS_CACHE ?? new URL("./.stats-cache.json", import.meta.url).pathname;
const USDC = 1e6;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function retry<T>(f: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await f();
    } catch (e) {
      if (i >= 5) throw e;
      await sleep(1500 * (i + 1));
    }
  }
}

interface Window extends WindowUsage {
  markets: number;
  touchesPaid: number;
}

interface Stats {
  cluster: string;
  programId: string;
  deployed: boolean;
  markets?: number;
  marketsTouched?: number;
  marketsResolved?: number;
  marketsActive?: number;
  liquidityUsd?: number;
  swaps?: number;
  buys?: number;
  sells?: number;
  volumeUsd?: number;
  feesUsd?: number;
  creatorFeesUsd?: number;
  uniqueWallets?: number;
  uniqueWalletsExcludingOurs?: number;
  swapsExcludingOurs?: number;
  wallets?: Record<string, { swaps: number; buys: number; volumeUsd: number; ours: boolean }>;
  claims?: number;
  claimedUsd?: number;
  split?: { since: string; before: Window; during: Window };
  vault?: { state: string; epoch: number; tvlUsd: number; sharePrice: number };
  asOf: string;
  notes: string[];
}

async function devnetStats(): Promise<Stats> {
  const conn = new Connection(DEVNET_URL, "confirmed");
  const out: Stats = {
    cluster: "devnet",
    programId: BACKSTOP_PROGRAM_ID.toBase58(),
    deployed: false,
    asOf: new Date().toISOString(),
    notes: [],
  };
  const info = await retry(() => conn.getAccountInfo(BACKSTOP_PROGRAM_ID));
  out.deployed = !!info?.executable;
  if (!out.deployed) return out;

  // The trial faucet treasury is ours; wallets it funds are outside users unless listed in SELF_WALLETS.
  const ours = new Set<string>(["AQyooiXua88P6PH1VhLm1FVfpzgUTBTFS3RZmSER8yZj", ...(process.env.SELF_WALLETS ?? "").split(",").filter(Boolean)]);
  const selfFile = new URL("../docs/self-wallets.txt", import.meta.url);
  if (fs.existsSync(selfFile))
    for (const l of fs.readFileSync(selfFile, "utf8").split("\n")) {
      const a = l.split("#")[0]!.trim();
      if (a) ours.add(a);
    }
  if (fs.existsSync(DEPLOY_JSON)) {
    const d = JSON.parse(fs.readFileSync(DEPLOY_JSON, "utf8"));
    for (const k of ["admin", "keeper", "traderWallet"]) if (d[k]) ours.add(d[k]);
  } else out.notes.push(`${DEPLOY_JSON} not found: "excluding ours" figures count every wallet`);

  const client = new BackstopClient(conn, { publicKey: Keypair.generate().publicKey } as never, { cluster: "devnet" });
  const markets = await retry(() => client.fetchTouchMarkets());
  out.markets = markets.length;
  out.marketsTouched = markets.filter((m) => m.touched).length;
  out.marketsResolved = markets.filter((m) => m.resolved).length;
  out.marketsActive = markets.filter((m) => !m.resolved && !m.touched && m.endTs > Date.now() / 1000).length;
  out.liquidityUsd = round(markets.filter((m) => !m.resolved).reduce((s, m) => s + m.liquidityUsd, 0));
  try {
    const v = await retry(() => client.fetchVault());
    out.vault = { state: v.state, epoch: v.epoch, tvlUsd: round(v.tvlUsd), sharePrice: v.sharePrice };
  } catch (e) {
    out.notes.push(`vault not read: ${(e as Error).message.slice(0, 80)}`);
  }

  // Swaps and claims: walk every transaction that touched a market (shared with the site's proof panel).
  const cfg = await retry(() => client.fetchConfig());
  const loaded = loadFactsCache(CACHE_FILE);
  if (loaded) out.notes.push(`${loaded} transactions read from ${CACHE_FILE}`);
  const u = await scanUsage({
    sinceTs: DURING_ONLY ? SINCE : undefined,
    conn,
    backstopProgram: BACKSTOP_PROGRAM_ID,
    pmAmmProgram: PM_AMM_PROGRAM_ID,
    collateralMint: cfg.collateralMint.toBase58(),
    markets: markets.map((m) => ({ pmMarket: m.pmMarket, touchMarket: m.address, resolved: m.resolved, touched: m.touched })),
    ours,
  });
  const ev = u.events ?? [];
  const mk = (from: number | null, to: number | null): Window => {
    const w = summarizeEvents(ev, ours, from, to);
    // Markets by start time; touches paid = claims on touched markets in the window (the on-chain payout trace).
    const n = markets.filter((m) => (from === null || m.startTs >= from) && (to === null || m.startTs < to)).length;
    return { ...w, markets: n, touchesPaid: w.claims };
  };
  saveFactsCache(CACHE_FILE);
  let before = mk(null, SINCE);
  if (DURING_ONLY) {
    // The scan skipped everything before --since, so the "before" block comes from the file a full run wrote.
    if (!fs.existsSync(BEFORE_FILE)) throw new Error(`--during-only needs ${BEFORE_FILE}; run once with --write-before first`);
    const saved = JSON.parse(fs.readFileSync(BEFORE_FILE, "utf8")) as { since: string; before: Window };
    if (saved.since !== SINCE_ISO) throw new Error(`${BEFORE_FILE} was written for --since ${saved.since}, not ${SINCE_ISO}`);
    before = { ...saved.before, markets: markets.filter((m) => m.startTs < SINCE).length };
    out.notes.push(`"before" block read from ${BEFORE_FILE} (a full run, final because the window is closed)`);
  } else if (WRITE_BEFORE) {
    fs.writeFileSync(BEFORE_FILE, JSON.stringify({ since: SINCE_ISO, writtenAt: new Date().toISOString(), before }, null, 2) + "\n");
    out.notes.push(`wrote the "before" block to ${BEFORE_FILE}`);
  }
  if (DURING_ONLY) out.notes.push("--during-only: the top-level totals above cover only transactions since --since");
  out.split = { since: SINCE_ISO, before, during: mk(SINCE, null) };
  Object.assign(out, {
    swaps: u.swaps, buys: u.buys, sells: u.sells, swapsExcludingOurs: u.outsideSwaps,
    volumeUsd: u.volumeUsd, feesUsd: u.feesUsd, creatorFeesUsd: u.creatorFeesUsd,
    uniqueWallets: u.wallets, uniqueWalletsExcludingOurs: u.outsideWallets,
    claims: u.claims, claimedUsd: u.paidUsd, wallets: u.byWallet,
  });
  out.notes.push(
    "Devnet collateral is pm-AMM's mock USDC, so all USD figures are test money.",
    "Volume is the USDC leg of each pm-AMM swap (fee included). Fees are 2% of it; the creator half (1%) is routed to the vault.",
    '"Ours" = admin, keeper and trader wallets in deploy/devnet.json, the trial faucet treasury, plus SELF_WALLETS. Wallets funded by the trial faucet count as outside.',
  );
  return out;
}

async function mainnetStats(): Promise<Stats> {
  const conn = new Connection(MAINNET_URL, "confirmed");
  const info = await retry(() => conn.getAccountInfo(BACKSTOP_PROGRAM_ID));
  const deployed = !!info?.executable;
  return {
    cluster: "mainnet-beta",
    programId: BACKSTOP_PROGRAM_ID.toBase58(),
    deployed,
    asOf: new Date().toISOString(),
    notes: deployed
      ? ["Program account exists on mainnet; per-market mainnet figures are not computed by this script yet."]
      : ["Backstop is not deployed on mainnet. No mainnet figures exist."],
  };
}

const round = (n: number) => Math.round(n * 100) / 100;

const results = [await devnetStats(), await mainnetStats()];
if (AS_JSON) console.log(JSON.stringify(results, null, 2));
else
  for (const s of results) {
    console.log(`\n== ${s.cluster} (${s.programId}) as of ${s.asOf}`);
    console.log(`deployed: ${s.deployed ? "yes" : "no"}`);
    for (const [k, v] of Object.entries(s))
      if (!["cluster", "programId", "deployed", "asOf", "notes"].includes(k)) console.log(`${k}: ${typeof v === "object" ? JSON.stringify(v) : v}`);
    if (s.split) {
      const row = (label: string, w: Window) =>
        console.log(
          `${label}: markets ${w.markets}, swaps ${w.swaps} (${w.buys} buys / ${w.sells} sells), volume $${w.volumeUsd}, fees $${w.feesUsd}, ` +
            `wallets ${w.wallets} (ours ${w.ourWallets} / outside ${w.outsideWallets}), swaps by outside wallets ${w.swapsExcludingOurs}, touches paid ${w.touchesPaid} ($${w.claimedUsd})`,
        );
      console.log(`-- split at ${s.split.since} (the two blocks are never summed)`);
      row("before", s.split.before);
      row("during the hackathon", s.split.during);
      console.log("note: keep docs/self-wallets.txt complete; wallets not listed there count as outside");
    }
    for (const n of s.notes) console.log(`note: ${n}`);
  }
