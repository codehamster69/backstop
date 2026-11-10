"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";
import { prefersReducedMotion } from "./brand/useReducedMotion";

/**
 * FLIP for a list: after each render, any child marked `data-flip="<key>"` that moved vertically slides from where it was
 * to where it is over 200ms. Rows that appear or leave are not animated, nothing moves when nothing moved (a poll that
 * returns the same data), and above `max` rows the list swaps without animation.
 */
export function useFlip(container: RefObject<HTMLElement>, max = 40) {
  const tops = useRef<Map<string, number>>(new Map());
  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const rows = Array.from(root.querySelectorAll<HTMLElement>("[data-flip]"));
    const next = new Map<string, number>();
    const animate = rows.length <= max && !prefersReducedMotion();
    for (const el of rows) {
      const key = el.dataset.flip!;
      const top = el.offsetTop;
      next.set(key, top);
      const was = tops.current.get(key);
      if (animate && was !== undefined && was !== top && el.animate) {
        el.animate([{ transform: `translateY(${was - top}px)` }, { transform: "none" }], { duration: 200, easing: "cubic-bezier(.16,1,.3,1)" });
      }
    }
    tops.current = next;
  });
}
