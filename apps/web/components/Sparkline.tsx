/** Share price by epoch: a small chart with the current price marked on the line. */
export function Sparkline({ returnsPct, current, label }: { returnsPct: number[]; current: number; label?: string }) {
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
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="block h-[120px] w-full" role="img" aria-label={label ?? "Share price by epoch"}>
      <line x1={fx} x2={w - padX} y1={h - 1} y2={h - 1} stroke="var(--seam)" strokeWidth="1" />
      <path d={`${path} L${lx},${h - 1} L${fx},${h - 1} Z`} fill="var(--bone)" fillOpacity="0.06" />
      <path d={path} fill="none" stroke="var(--bone)" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lx} cy={ly} r="4" fill="var(--brass)" />
      <text x={lx! + 10} y={ly! + 4} fill="var(--bone)" fontSize="13" fontWeight="500" style={{ fontVariantNumeric: "tabular-nums" }}>
        {current.toFixed(4)}
      </text>
    </svg>
  );
}
