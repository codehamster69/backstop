"use client";

import { friendlyError } from "./errors";
import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "@/components/Providers";
import { DATA_MODE } from "./config";

/** Unix seconds, ticking. */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export interface AsyncState<T> {
  data: T | undefined;
  error: string | null;
  loading: boolean;
}

export const POLL_MS = 15_000;

/**
 * Runs `fn` on mount and whenever `deps` or the app refresh counter change.
 * In live mode it also refetches every 15s while the tab is visible (and once on return to a tab that
 * was hidden past the interval). A refetch that returns the same data keeps the previous state object,
 * so nothing re-renders and no arrival animation replays; a failed refetch keeps the data on screen.
 * Pass `{ poll: false }` for expensive reads such as mainnet position scans.
 */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], opts: { poll?: boolean } = {}): AsyncState<T> {
  const { version } = useApp();
  const [state, setState] = useState<AsyncState<T>>({ data: undefined, error: null, loading: true });
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: null }));
    fnRef
      .current()
      .then((data) => !cancelled && setState({ data, error: null, loading: false }))
      .catch((e) => !cancelled && setState({ data: undefined, error: messageOf(e), loading: false }));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, version]);

  const poll = DATA_MODE === "live" && opts.poll !== false;
  useEffect(() => {
    if (!poll) return;
    let cancelled = false;
    let last = Date.now();
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      last = Date.now();
      fnRef
        .current()
        .then((data) => {
          if (cancelled) return;
          setState((s) => (s.data !== undefined && sameData(s.data, data) ? s : { data, error: null, loading: false }));
        })
        .catch(() => {
          /* keep what is on screen; the next tick tries again */
        });
    };
    const id = setInterval(tick, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - last >= POLL_MS) tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, version, poll]);
  return state;
}

function sameData(a: unknown, b: unknown): boolean {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

export function messageOf(e: unknown): string {
  const raw = e instanceof Error ? `${e.name !== "Error" ? e.name + ": " : ""}${e.message}` : String(e);
  // The raw error goes to the console so a screenshot plus the console is enough to diagnose a failure.
  if (typeof console !== "undefined") console.error("[backstop] raw error:", e);
  return friendlyError(raw);
}

export type TxState =
  | { status: "idle" }
  | { status: "pending" }
  | { status: "success"; signature: string }
  | { status: "error"; message: string };

/** Wraps a chain action with pending / success / error state. */
export function useTx() {
  const { refresh } = useApp();
  const [state, setState] = useState<TxState>({ status: "idle" });
  const run = useCallback(
    async (fn: () => Promise<string>): Promise<string | null> => {
      setState({ status: "pending" });
      try {
        const signature = await fn();
        setState({ status: "success", signature });
        refresh();
        return signature;
      } catch (e) {
        setState({ status: "error", message: messageOf(e) });
        return null;
      }
    },
    [refresh],
  );
  const reset = useCallback(() => setState({ status: "idle" }), []);
  return { state, run, reset };
}
