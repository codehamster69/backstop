"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { shouldTick } from "./stagger";

/**
 * Wraps a live number. When `value` changes after the first render the text brightens from Mist to Bone and settles
 * back over 600ms. Equal values (a refetch returning the same number) do nothing. Never coloured Brass, Flare or Tide.
 */
export function Tick({ value, children, className = "" }: { value: string | number; children?: ReactNode; className?: string }) {
  const prev = useRef<string | number | undefined>(undefined);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (shouldTick(prev.current, value)) setN((x) => x + 1);
    prev.current = value;
  }, [value]);
  // Alternate two identical keyframes so a second change restarts the animation.
  const cls = n === 0 ? "" : n % 2 ? "tick-a" : "tick-b";
  return <span className={`${cls} ${className}`.trim() || undefined}>{children ?? value}</span>;
}
