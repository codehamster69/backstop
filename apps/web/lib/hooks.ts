"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useApp } from "@/components/Providers";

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

/** Runs `fn` on mount and whenever `deps` or the app refresh counter change. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): AsyncState<T> {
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
  return state;
}

export function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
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
