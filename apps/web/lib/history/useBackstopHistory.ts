"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DataLayer } from "../data";
import { CLUSTER, DATA_MODE } from "../config";
import { scanHistory } from "./fetch";
import { mockHistory } from "./mock";
import type { HistoryRecord } from "./parse";
import { emptyCache, loadCache, mergeScan, saveCache, type HistoryCache } from "./store";

export interface BackstopHistory {
  records: HistoryRecord[];
  /** First load with nothing cached to show yet. */
  loading: boolean;
  refreshing: boolean;
  loadingOlder: boolean;
  exhausted: boolean;
  /** Plain-words problem; cached rows stay on screen. */
  error: string | null;
  /** Some transactions were skipped (rate limit) and will be retried. */
  incomplete: boolean;
  refresh: () => void;
  loadOlder: () => void;
}

function describe(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/429|too many|rate/i.test(msg)) return "The network is rate limiting us right now. Your saved history is shown; try Refresh in a moment.";
  return "We could not read your history from the network. Your saved history is shown; try Refresh in a moment.";
}

/**
 * The wallet's Backstop ledger: cached rows first, then only the signatures newer than the cache.
 * `owner` is the connected wallet; `data` supplies the demo ledger in mock mode.
 */
export function useBackstopHistory(owner: string | null, data: DataLayer): BackstopHistory {
  const [cache, setCache] = useState<HistoryCache | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cacheRef = useRef<HistoryCache | null>(null);
  /** Wallet being scanned right now, so a second click waits and a stale scan never lands on another wallet. */
  const busy = useRef<string | null>(null);
  const current = useRef<string | null>(owner);
  current.current = owner;
  const live = DATA_MODE === "live";

  const commit = useCallback(
    (next: HistoryCache) => {
      cacheRef.current = next;
      setCache(next);
      if (owner) saveCache(owner, CLUSTER, next);
    },
    [owner],
  );

  const run = useCallback(
    async (mode: "auto" | "older") => {
      if (!owner || busy.current === owner) return;
      busy.current = owner;
      mode === "older" ? setLoadingOlder(true) : setRefreshing(true);
      setError(null);
      try {
        if (!live) {
          const markets = await data.fetchTouchMarkets();
          const records = mockHistory(markets, Math.floor(Date.now() / 1000));
          if (current.current !== owner) return;
          cacheRef.current = { ...emptyCache(), records, exhausted: true };
          setCache(cacheRef.current);
          return;
        }
        const base = cacheRef.current ?? emptyCache();
        const kind = mode === "older" ? "older" : base.newest ? "newer" : "first";
        const scan = await scanHistory(owner, {
          until: kind === "newer" ? base.newest : undefined,
          before: kind === "older" ? base.oldest : undefined,
          retry: base.failed,
        });
        if (current.current === owner) commit(mergeScan(base, scan, kind));
      } catch (e) {
        if (current.current === owner) setError(describe(e));
      } finally {
        if (busy.current === owner) busy.current = null;
        setLoading(false);
        setRefreshing(false);
        setLoadingOlder(false);
      }
    },
    [owner, live, data, commit],
  );

  // New wallet: show its cache at once, then ask the network only for what is newer.
  useEffect(() => {
    cacheRef.current = null;
    setCache(null);
    setError(null);
    if (!owner) return;
    const cached = live ? loadCache(owner, CLUSTER) : null;
    cacheRef.current = cached;
    setCache(cached);
    setLoading(!cached);
    void run("auto");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, live]);

  return {
    records: cache?.records ?? [],
    loading: loading && !cache,
    refreshing,
    loadingOlder,
    exhausted: cache?.exhausted ?? false,
    error,
    incomplete: (cache?.failed.length ?? 0) > 0,
    refresh: () => void run("auto"),
    loadOlder: () => void run("older"),
  };
}
