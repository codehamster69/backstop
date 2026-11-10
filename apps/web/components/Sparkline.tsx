/** Cumulative share price built from per-epoch returns, drawn as a small line. */
export function Sparkline({ returnsPct, current }: { returnsPct: number[]; current: number }) {
  // Work backwards from the current price so the last point matches the live share price.
  const pts: number[] = [current];
  for (let i = returnsPct.length - 1; i >= 0; i--) pts.unshift(pts[0]! / (1 + returnsPct[i]! / 100));
  const lo = Math.min(...pts);
  const hi = Math.max(...pts);
  const w = 240;
  const h = 56;
  const path = pts
    .map((p, i) => `${i === 0 ? "M" : "L"}${((i / (pts.length - 1)) * w).toFixed(1)},${(h - 4 - ((p - lo) / (hi - lo || 1)) * (h - 8)).toFixed(1)}`)
    .join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-14 w-full" role="img" aria-label="Share price by epoch" preserveAspectRatio="none">
      <path d={`${path} L${w},${h} L0,${h} Z`} fill="rgba(61,220,151,0.08)" />
      <path d={path} fill="none" stroke="#3ddc97" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}
