"use client";

import { useEffect, useRef, useState } from "react";
import { shouldTick } from "./motion";

/** Class to put on an element (SVG included) that should brighten once each time `value` changes. Empty until then. */
export function useTickClass(value: string | number): string {
  const prev = useRef<string | number | undefined>(undefined);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (shouldTick(prev.current, value)) setN((x) => x + 1);
    prev.current = value;
  }, [value]);
  return n === 0 ? "" : n % 2 ? "tick-a" : "tick-b";
}
