"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

/**
 * Share price by epoch. The line draws left to right (620ms) and then its area fades in, both once on mount.
 * Hover or focus shows a hairline crosshair and the epoch's value; with the chart focused, the arrow keys move between epochs.
 * `epochs` names each epoch's returns, so point i + 1 is the price after epochs[i] and point 0 is the price before the first.
 */
export function Sparkline({ returnsPct, current, label, epochs }: { returnsPct: number[]; current: number; label?: string; epochs?: number[] }) {
  const price = current;
  // Work backwards from the current price so the last point matches the live share price.
  const pts: number[] = [price];
  for (let i = returnsPct.length - 1; i >= 0; i--) pts.unshift(pts[0]! / (1 + returnsPct[i]! / 100));
  const lo = Math.min(...pts);
  const hi = Math.max(...pts);
  const w = 720;
  const h = 120;
  const padX = 6;
  const padTop = 22;
  const padBottom = 12;
  const xy = pts.map((p, i) => [
    padX + (i / Math.max(1, pts.length - 1)) * (w - padX * 2 - 56),
    padTop + (1 - (p - lo) / (hi - lo || 1)) * (h - padTop - padBottom),
  ]);
  const path = xy.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x!.toFixed(1)},${y!.toFixed(1)}`).join(" ");
  const [lx, ly] = xy[xy.length - 1]!;
  const [fx] = xy[0]!;

  const [at, setAt] = useState<number | null>(null);
  const box = useRef<SVGSVGElement>(null);
  const nameOf = (i: number) => (i === 0 ? "Start" : epochs?.[i - 1] != null ? `Epoch ${epochs[i - 1]}` : `Point ${i}`);

  function onMove(e: PointerEvent) {
    const r = box.current?.getBoundingClientRect();
    if (!r || r.width === 0) return;
    const x = ((e.clientX - r.left) / r.width) * w;
    let best = 0;
    for (let i = 1; i < xy.length; i++) if (Math.abs(xy[i]![0]! - x) < Math.abs(xy[best]![0]! - x)) best = i;
    setAt(best);
  }
  function onKey(e: KeyboardEvent) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    setAt((cur) => {
      const i = cur ?? pts.length - 1;
      if (e.key === "Home") return 0;
      if (e.key === "End") return pts.length - 1;
      return Math.min(pts.length - 1, Math.max(0, i + (e.key === "ArrowRight" ? 1 : -1)));
    });
  }

  const cx = at != null ? xy[at]![0]! : 0;
  const cy = at != null ? xy[at]![1]! : 0;
  const readout = at != null ? `${nameOf(at)}  ${pts[at]!.toFixed(4)}` : "";
  const flip = cx > w * 0.6;

  return (
    <svg
      ref={box}
      viewBox={`0 0 ${w} ${h}`}
      className="block h-[120px] w-full touch-pan-y outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-seam2"
      role="slider"
      tabIndex={0}
      aria-label={label ?? "Share price by epoch"}
      aria-valuemin={0}
      aria-valuemax={pts.length - 1}
      aria-valuenow={at ?? pts.length - 1}
      aria-valuetext={at != null ? `${nameOf(at)}, ${pts[at]!.toFixed(4)}` : `Now, ${current.toFixed(4)}`}
      onPointerMove={onMove}
      onPointerDown={onMove}
      onPointerLeave={() => setAt(null)}
      onFocus={() => setAt((c) => c ?? pts.length - 1)}
      onBlur={() => setAt(null)}
      onKeyDown={onKey}
    >
      <line x1={fx} x2={w - padX} y1={h - 1} y2={h - 1} stroke="var(--seam)" strokeWidth="1" />
      <path className="spark-area" d={`${path} L${lx},${h - 1} L${fx},${h - 1} Z`} fill="var(--bone)" fillOpacity="0.06" />
      <path className="spark-line" pathLength={1} d={path} fill="none" stroke="var(--bone)" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lx} cy={ly} r="4" fill="var(--brass)" />
      <text x={lx! + 10} y={ly! + 4} fill="var(--bone)" fontSize="13" fontWeight="500" style={{ fontVariantNumeric: "tabular-nums" }} opacity={at != null && at !== pts.length - 1 ? 0.35 : 1}>
        {current.toFixed(4)}
      </text>
      {at != null && (
        <g pointerEvents="none" data-testid="chart-crosshair">
          <line x1={cx} x2={cx} y1={4} y2={h - 1} stroke="var(--seam-strong)" strokeWidth="1" />
          <circle cx={cx} cy={cy} r="3.5" fill="var(--bone)" />
          <text x={flip ? cx - 8 : cx + 8} y={14} fill="var(--bone)" fontSize="12.5" textAnchor={flip ? "end" : "start"} style={{ fontVariantNumeric: "tabular-nums" }}>
            {readout}
          </text>
        </g>
      )}
    </svg>
  );
}
