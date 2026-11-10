"use client";

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** "ssr": server markup, final state, nothing hidden. "armed": hidden, waiting to enter view. "shown": arrived. */
export type RevealPhase = "ssr" | "armed" | "shown";

/** True once the element has entered the viewport (once, never resets). Always false on the server. */
export function useInView<T extends Element = HTMLElement>(options?: IntersectionObserverInit): [RefObject<T>, boolean] {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { rootMargin: "0px 0px -8% 0px", ...options },
    );
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen]);
  return [ref, seen];
}

/**
 * Drives a reveal: the server and the first paint show the final state (so no JavaScript means no hidden content),
 * the client arms the element before the next paint and shows it when it enters view.
 */
export function useRevealPhase<T extends Element = HTMLElement>(): [RefObject<T>, RevealPhase] {
  const [ref, seen] = useInView<T>();
  const [armed, setArmed] = useState(false);
  useIso(() => setArmed(true), []);
  return [ref, !armed ? "ssr" : seen ? "shown" : "armed"];
}

const visited = new Set<string>();

/**
 * True the first time `key` is seen in this page session (a hard load), false on every later mount.
 * Lets a page play its arrival once and skip it when the user navigates back.
 */
export function useFirstVisit(key: string): boolean {
  const first = useRef<boolean | null>(null);
  if (first.current === null) {
    first.current = !visited.has(key);
    visited.add(key);
  }
  return first.current;
}
