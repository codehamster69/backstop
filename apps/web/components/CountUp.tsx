"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { easeOutCubic } from "./brand/catch";
import { prefersReducedMotion } from "./brand/useReducedMotion";
import { Tick } from "./motion";

const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * A figure that counts up from 0 over 600ms the first time it mounts (the page's first load, never a refetch).
 * Afterwards a changed value either rolls to the new one (`roll`, for numbers the user just acted on) or brightens
 * with Tick. The server and reduced motion show the final text at once. Text is written through a ref and always
 * ends exactly on `format(value)`.
 */
export function CountUp({ value, format, roll = false }: { value: number; format: (n: number) => string; roll?: boolean }) {
  const el = useRef<HTMLSpanElement>(null);
  const shown = useRef(value);
  const first = useRef(true);
  const raf = useRef(0);
  const fmt = useRef(format);
  fmt.current = format;

  useIso(() => {
    const node = el.current;
    if (!node) return;
    const isFirst = first.current;
    first.current = false;
    const from = isFirst ? 0 : shown.current;
    const duration = isFirst ? 600 : roll ? 320 : 0;
    cancelAnimationFrame(raf.current);
    const finish = () => {
      shown.current = value;
      node.textContent = fmt.current(value);
    };
    if (from === value || duration === 0 || prefersReducedMotion() || !Number.isFinite(from) || !Number.isFinite(value)) return finish();
    const t0 = performance.now();
    node.textContent = fmt.current(from);
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / duration);
      if (k >= 1) return finish();
      shown.current = from + (value - from) * easeOutCubic(k);
      node.textContent = fmt.current(shown.current);
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [value, roll]);

  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const text = format(value);
  const body = <span ref={el}>{text}</span>;
  return roll ? body : <Tick value={text}>{body}</Tick>;
}
