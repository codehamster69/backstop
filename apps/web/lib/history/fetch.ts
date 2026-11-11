// Reads a wallet's Backstop history from the RPC. Pages through getSignaturesForAddress, fetches
// each transaction (a few at a time, with backoff on rate limits) and hands it to parseTx.
// Nothing here is cached; see store.ts for the cache and useBackstopHistory.ts for the state.

import { Connection, PublicKey } from "@solana/web3.js";
import { CLUSTER, RPC_URL } from "../config";
import { parseTx, type HistoryRecord, type ParsableTx, type ParseContext } from "./parse";

const DEFAULT_RPC = { devnet: "https://api.devnet.solana.com", "mainnet-beta": "https://api.mainnet-beta.solana.com" };
export const PAGE = 100;
const CONCURRENCY = 5;
const MAX_NEWER_PAGES = 5;

export interface ScanResult {
  records: HistoryRecord[];
  /** Signatures that could not be fetched (rate limits); retried on the next refresh. */
  failed: string[];
  /** Every signature this scan tried, so the cache can clear retries that now succeed. */
  attempted: string[];
  /** Newest signature seen in this scan, undefined when the scan found nothing. */
  newest?: string;
  /** Oldest signature seen, the cursor for "Show older". */
  oldest?: string;
  /** No older signatures remain. */
  exhausted: boolean;
}

export interface ScanOptions {
  /** Only signatures newer than this one (incremental refresh). */
  until?: string;
  /** Only signatures older than this one ("Show older"). */
  before?: string;
  /** Signatures that failed last time, fetched again regardless of the cursors. */
  retry?: string[];
}

export function historyConnection(): Connection {
  return new Connection(RPC_URL || DEFAULT_RPC[CLUSTER], "confirmed");
}

async function context(connection: Connection, wallet: string): Promise<ParseContext> {
  const sdk = await import("@backstop/sdk");
  const client = new sdk.BackstopClient(connection, sdk.readOnlyWallet(new PublicKey(wallet)) as never, { cluster: CLUSTER });
  // The config's collateral mint is authoritative: devnet runs on pm-AMM's mock USDC.
  const config = await client.fetchConfig();
  return {
    wallet,
    usdcMint: config.collateralMint.toBase58(),
    backstopProgram: sdk.BACKSTOP_PROGRAM_ID.toBase58(),
    pmAmmProgram: sdk.PM_AMM_PROGRAM_ID.toBase58(),
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function withBackoff<T>(fn: () => Promise<T>): Promise<T> {
  let wait = 600;
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      if (attempt >= 3) throw e;
      await sleep(wait);
      wait *= 2;
    }
  }
}

async function loadTx(connection: Connection, signature: string): Promise<ParsableTx | null> {
  const res = await withBackoff(() => connection.getTransaction(signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }));
  if (!res || !res.meta) return null;
  const msg = res.transaction.message;
  const keys = msg.getAccountKeys({ accountKeysFromLookups: res.meta.loadedAddresses });
  const bal = (list: typeof res.meta.preTokenBalances) =>
    (list ?? []).map((b) => ({ accountIndex: b.accountIndex, mint: b.mint, owner: b.owner, amount: b.uiTokenAmount.amount }));
  return {
    signature,
    blockTime: res.blockTime ?? null,
    failed: res.meta.err !== null,
    accountKeys: keys.staticAccountKeys.concat(keys.accountKeysFromLookups?.writable ?? [], keys.accountKeysFromLookups?.readonly ?? []).map((k) => k.toBase58()),
    instructions: msg.compiledInstructions.map((i) => ({ programIdIndex: i.programIdIndex, accounts: i.accountKeyIndexes, data: i.data })),
    preTokenBalances: bal(res.meta.preTokenBalances),
    postTokenBalances: bal(res.meta.postTokenBalances),
  };
}

/** Maps with at most `CONCURRENCY` calls in flight, keeping the input order. */
async function pool<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i] as T);
      }
    }),
  );
  return out;
}

export async function scanHistory(wallet: string, opts: ScanOptions = {}): Promise<ScanResult> {
  const connection = historyConnection();
  const owner = new PublicKey(wallet);
  const ctx = await context(connection, wallet);

  // Collect signatures newest first. An incremental refresh may need several pages to reach `until`.
  const sigs: { signature: string; err: unknown }[] = [];
  let before = opts.before;
  let exhausted = false;
  for (let page = 0; page < (opts.until ? MAX_NEWER_PAGES : 1); page++) {
    const rows = await withBackoff(() => connection.getSignaturesForAddress(owner, { limit: PAGE, before, until: opts.until }, "confirmed"));
    sigs.push(...rows);
    exhausted = rows.length < PAGE;
    if (exhausted) break;
    before = rows[rows.length - 1]!.signature;
  }

  const todo = [...new Set([...(opts.retry ?? []), ...sigs.filter((s) => !s.err).map((s) => s.signature)])];
  const results = await pool(todo, async (signature) => {
    try {
      const tx = await loadTx(connection, signature);
      return { signature, record: tx ? parseTx(tx, ctx) : null, ok: true as const };
    } catch {
      return { signature, record: null, ok: false as const };
    }
  });

  return {
    records: results.flatMap((r) => (r.record ? [r.record] : [])),
    failed: results.filter((r) => !r.ok).map((r) => r.signature),
    attempted: todo,
    newest: sigs[0]?.signature,
    oldest: sigs[sigs.length - 1]?.signature,
    exhausted: opts.until ? false : exhausted,
  };
}
