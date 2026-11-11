// Cache of parsed records, one entry per wallet and cluster, in localStorage. The cache is a
// convenience: every read and write is guarded, and the page works with it blocked.

import type { HistoryRecord } from "./parse";
import type { ScanResult } from "./fetch";

export interface HistoryCache {
  v: 1;
  records: HistoryRecord[];
  /** Newest signature scanned: the next refresh asks only for what is newer. */
  newest?: string;
  /** Oldest signature scanned: "Show older" continues from here. */
  oldest?: string;
  exhausted: boolean;
  /** Signatures whose fetch failed, retried on the next refresh. */
  failed: string[];
}

export const emptyCache = (): HistoryCache => ({ v: 1, records: [], exhausted: false, failed: [] });

export const cacheKey = (wallet: string, cluster: string) => `backstop:history:v1:${cluster}:${wallet}`;

export function loadCache(wallet: string, cluster: string): HistoryCache | null {
  try {
    const raw = window.localStorage.getItem(cacheKey(wallet, cluster));
    if (!raw) return null;
    const c = JSON.parse(raw) as HistoryCache;
    return c && c.v === 1 && Array.isArray(c.records) ? c : null;
  } catch {
    return null;
  }
}

export function saveCache(wallet: string, cluster: string, cache: HistoryCache): void {
  try {
    window.localStorage.setItem(cacheKey(wallet, cluster), JSON.stringify(cache));
  } catch {
    /* private window or full storage: the ledger still shows, it just reloads next visit */
  }
}

/** Newest first; ties keep a stable order by signature. */
export function sortRecords(records: HistoryRecord[]): HistoryRecord[] {
  return [...records].sort((a, b) => (b.blockTime ?? 0) - (a.blockTime ?? 0) || a.signature.localeCompare(b.signature));
}

/**
 * Folds a scan into the cache. `mode` says which window the scan covered: "first" (nothing cached),
 * "newer" (until the cached newest) or "older" (before the cached oldest).
 */
export function mergeScan(cache: HistoryCache, scan: ScanResult, mode: "first" | "newer" | "older"): HistoryCache {
  const bySig = new Map(cache.records.map((r) => [r.signature, r]));
  for (const r of scan.records) bySig.set(r.signature, r);
  const attempted = new Set(scan.attempted);
  const next: HistoryCache = {
    v: 1,
    records: sortRecords([...bySig.values()]),
    newest: cache.newest,
    oldest: cache.oldest,
    exhausted: cache.exhausted,
    failed: [...new Set([...cache.failed.filter((s) => !attempted.has(s)), ...scan.failed])],
  };
  if (mode === "first") {
    next.newest = scan.newest;
    next.oldest = scan.oldest;
    next.exhausted = scan.exhausted;
  } else if (mode === "newer") {
    next.newest = scan.newest ?? cache.newest;
  } else {
    next.oldest = scan.oldest ?? cache.oldest;
    next.exhausted = scan.exhausted;
  }
  return next;
}
