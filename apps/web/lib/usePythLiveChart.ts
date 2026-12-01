"use client";

import { useEffect, useRef, useState } from "react";
import type { Asset } from "@backstop/core";

export const TIMEFRAMES = ["15M", "1H", "4H", "24H"] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];
export type ChartPoint = readonly [t: number, price: number];

const TICK_MS = 3000;

/** "coinbase" when the Pyth history API refused and the route drew the chart from Coinbase candles. */
export type ChartSource = "pyth" | "coinbase";

async function history(asset: Asset, tf: Timeframe, signal: AbortSignal): Promise<{ points: ChartPoint[]; source: ChartSource }> {
  const r = await fetch(`/api/chart?asset=${asset}&tf=${tf}`, { signal });
  if (!r.ok) throw new Error("history");
  const j = (await r.json()) as { points?: ChartPoint[]; source?: ChartSource };
  if (!j.points?.length) throw new Error("history");
  return { points: j.points, source: j.source ?? "pyth" };
}

/**
 * Pyth history for the asset and timeframe, then live ticks appended every few seconds from the Hermes price route.
 * Returns the series, the live mark, the 24h change (fraction), and whether data could not be loaded.
 */
export function usePythLiveChart(asset: Asset, tf: Timeframe, enabled = true) {
  const [points, setPoints] = useState<ChartPoint[]>([]);
  const [live, setLive] = useState<number | null>(null);
  const [open24, setOpen24] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [source, setSource] = useState<ChartSource>("pyth");
  const pointsRef = useRef(points);
  pointsRef.current = points;

  // History for the chosen timeframe.
  useEffect(() => {
    if (!enabled) return;
    const ac = new AbortController();
    setLoading(true);
    setError(false);
    setPoints([]);
    history(asset, tf, ac.signal)
      .then((h) => {
        setPoints(h.points);
        setSource(h.source);
        setLoading(false);
      })
      .catch((e) => {
        if (ac.signal.aborted) return;
        void e;
        setError(true);
        setLoading(false);
      });
    return () => ac.abort();
  }, [asset, tf, enabled]);

  // 24h reference for the percentage change.
  useEffect(() => {
    if (!enabled) return;
    const ac = new AbortController();
    setOpen24(null);
    history(asset, "24H", ac.signal)
      .then((h) => setOpen24(h.points[0]![1]))
      .catch(() => {});
    return () => ac.abort();
  }, [asset, enabled]);

  // Live ticks.
  useEffect(() => {
    if (!enabled) return;
    let stop = false;
    const tick = async () => {
      if (document.hidden) return;
      try {
        const r = await fetch("/api/prices", { cache: "no-store" });
        if (!r.ok) return;
        const spot = ((await r.json()) as Record<string, number>)[asset];
        if (stop || spot === undefined || !Number.isFinite(spot)) return;
        setLive(spot);
        const now = Math.floor(Date.now() / 1000);
        setPoints((prev) => (prev.length ? [...prev, [now, spot] as const].slice(-2000) : prev));
      } catch {
        /* keep the last tick */
      }
    };
    setLive(null);
    void tick();
    const id = setInterval(tick, TICK_MS);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [asset, enabled]);

  const mark = live ?? (points.length ? points[points.length - 1]![1] : null);
  const change24 = mark != null && open24 ? mark / open24 - 1 : null;
  return { points, mark, change24, loading, error, source };
}
