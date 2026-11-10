"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { easeOutCubic } from "./catch";
import { prefersReducedMotion } from "./useReducedMotion";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

type Props = {
  value: number;
  format: (n: number) => string;
  durationMs?: number;
  className?: string;
  "data-testid"?: string;
};

/**
 * Shows `format(value)`. When `value` changes after mount it tweens from the shown value
 * to the new one (ease-out cubic). Text is written through a ref, never React state, and
 * always ends exactly on `format(value)`.
 */
export function RollingNumber({ value, format, durationMs = 320, className, "data-testid": testId }: Props) {
  const el = useRef<HTMLSpanElement>(null);
  const shown = useRef(value);
  const raf = useRef(0);
  const fmt = useRef(format);
  fmt.current = format;

  useIsoLayoutEffect(() => {
    const node = el.current;
    const to = value;
    const from = shown.current;
    cancelAnimationFrame(raf.current);
    if (!node) return;
    const finish = () => {
      shown.current = to;
      node.textContent = fmt.current(to);
    };
    if (from === to || durationMs <= 0 || prefersReducedMotion() || !Number.isFinite(from) || !Number.isFinite(to)) {
      finish();
      return;
    }
    const t0 = performance.now();
    // Paint the start value before the browser shows React's final text.
    node.textContent = fmt.current(from);
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / durationMs);
      if (k >= 1) return finish();
      shown.current = from + (to - from) * easeOutCubic(k);
      node.textContent = fmt.current(shown.current);
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf.current);
    };
  }, [value, durationMs]);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  return (
    <span ref={el} className={className} data-testid={testId}>
      {format(value)}
    </span>
  );
}
