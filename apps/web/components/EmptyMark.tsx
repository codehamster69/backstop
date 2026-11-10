"use client";

import { useEffect, useRef } from "react";
import { prefersReducedMotion } from "./brand/useReducedMotion";

const FALL_MS = 380;
const TOTAL_MS = 900;
const DROP = 15; // grid units above its rest position (the mark grid is 32 wide)

/** Offset of the ball at time t: a fall that eases in, then one small damped hop on the bar (always up, never into it). */
function offset(t: number): number {
  if (t < FALL_MS) return -DROP * (1 - Math.pow(t / FALL_MS, 2.2));
  const dt = t - FALL_MS;
  return -Math.abs(2.4 * Math.exp(-dt / 170) * Math.sin(dt / 55));
}

/** The mark at 56px for empty and disconnected states. The ball settles onto the bar once, on mount. */
export function EmptyMark({ size = 56 }: { size?: number }) {
  const ball = useRef<SVGCircleElement>(null);
  useEffect(() => {
    const el = ball.current;
    if (!el || prefersReducedMotion() || !el.animate) return;
    const frames: Keyframe[] = [];
    for (let t = 0; t <= TOTAL_MS; t += 30) frames.push({ transform: `translateY(${offset(t).toFixed(3)}px)`, offset: t / TOTAL_MS });
    const a = el.animate(frames, { duration: TOTAL_MS, easing: "linear" });
    return () => a.cancel();
  }, []);
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden data-testid="empty-mark" className="overflow-visible">
      <circle ref={ball} cx="16" cy="13" r="7.5" fill="#efe9dc" />
      <rect x="3" y="21.5" width="26" height="4" rx="1" fill="#e8b04a" />
    </svg>
  );
}
