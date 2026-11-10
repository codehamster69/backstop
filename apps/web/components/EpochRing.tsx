"use client";

import { useEffect, useRef } from "react";

const R = 56;
const C = 2 * Math.PI * R;
const LIVE_DEFAULT = 0.62;

export function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Epoch ring. Open: an empty ring. Live: a Brass arc from 12 o'clock.
 * `progress` is 0..1; when undefined and live, the arc sits at a fixed 62%.
 */
export function EpochRing({ state, epoch, progress }: { state: "open" | "live"; epoch: number; progress?: number }) {
  const live = state === "live";
  const frac = live ? Math.min(1, Math.max(0, progress ?? LIVE_DEFAULT)) : 0;
  const arc = useRef<SVGCircleElement>(null);
  const drawn = useRef(false);

  useEffect(() => {
    const el = arc.current;
    if (!el || !live) return;
    if (!drawn.current && !reducedMotion() && el.animate) {
      el.animate([{ strokeDasharray: `0 ${C}` }, { strokeDasharray: `${C * frac} ${C}` }], {
        duration: 620,
        easing: "cubic-bezier(.16,1,.3,1)",
      });
    }
    drawn.current = true;
  }, [live, frac]);

  return (
    <div className="relative h-[132px] w-[132px] flex-none">
      <svg
        viewBox="0 0 132 132"
        className="h-full w-full"
        role="img"
        aria-label={live ? `Epoch ${epoch} is live` : `Epoch ${epoch} is open`}
      >
        <circle cx="66" cy="66" r={R} fill="none" stroke={live ? "var(--seam)" : "var(--seam-strong)"} strokeWidth="2" />
        {live && (
          <circle
            ref={arc}
            cx="66"
            cy="66"
            r={R}
            fill="none"
            stroke="var(--brass)"
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray={`${C * frac} ${C}`}
            transform="rotate(-90 66 66)"
          />
        )}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-display text-[26px] leading-none text-bone" style={{ fontVariationSettings: '"opsz" 36' }} data-testid="epoch-state">
          {live ? "Live" : "Open"}
        </span>
        <span className="num mt-1.5 text-[12px] text-mist">Epoch {epoch}</span>
      </div>
    </div>
  );
}
