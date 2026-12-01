"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Asset, TouchMarketView } from "@backstop/core";
import { pct, price } from "@/lib/format";
import { TIMEFRAMES, usePythLiveChart, type Timeframe } from "@/lib/usePythLiveChart";
import { Skeleton } from "./ui";

const H = 280;
const PAD = { t: 14, b: 22, l: 8 };
const LABEL_H = 17;

interface Line {
  m: TouchMarketView;
  y: number;
  labelY?: number;
  w: number; // 0..1 liquidity weight
}

/** Live Pyth price with the listed cover lines drawn across it. Hover a line to light up its row in the ladder, and the reverse. */
export function PriceChart({
  asset,
  markets,
  highlighted,
  onHover,
  onSelect,
}: {
  asset: Asset;
  markets: TouchMarketView[];
  highlighted: string | null;
  onHover: (address: string | null) => void;
  onSelect: (address: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const [tf, setTf] = useState<Timeframe>("1H");
  const { points, mark, change24, loading, error, source } = usePythLiveChart(asset, tf, open);
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [cursor, setCursor] = useState<number | null>(null);

  // Collapsed by default on phones.
  useEffect(() => {
    if (window.matchMedia("(max-width: 767px)").matches) setOpen(false);
  }, []);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [open]);

  const narrow = width > 0 && width < 520;
  const padR = narrow ? 8 : 132;
  const plotW = Math.max(0, width - PAD.l - padR);
  const plotH = H - PAD.t - PAD.b;

  const geo = useMemo(() => {
    if (points.length < 2) return null;
    const t0 = points[0]![0];
    const t1 = Math.max(points[points.length - 1]![0], t0 + 1);
    let lo = Math.min(...points.map((p) => p[1]));
    let hi = Math.max(...points.map((p) => p[1]));
    const span = Math.max(hi - lo, (mark ?? hi) * 0.002);
    // Strikes within three spans of the data stretch the axis; farther ones are left off the chart.
    const near = markets.map((m) => m.barrier).filter((b) => b > lo - 3 * span && b < hi + 3 * span);
    lo = Math.min(lo, ...near);
    hi = Math.max(hi, ...near);
    const pad = (hi - lo) * 0.08;
    lo -= pad;
    hi += pad;
    const x = (t: number) => PAD.l + ((t - t0) / (t1 - t0)) * plotW;
    const y = (v: number) => PAD.t + (1 - (v - lo) / (hi - lo)) * plotH;
    return { t0, t1, lo, hi, x, y };
  }, [points, markets, mark, plotW, plotH]);

  const { lines, markLabelY } = useMemo(() => {
    if (!geo) return { lines: [] as Line[], markLabelY: null as number | null };
    const liqs = markets.map((m) => m.liquidityUsd);
    const lo = Math.min(...liqs);
    const hi = Math.max(...liqs);
    const items: { l: Line | null; y: number; labelY: number }[] = markets
      .map((m) => ({ m, y: geo.y(m.barrier) }))
      .filter(({ y }) => y >= PAD.t - 0.5 && y <= PAD.t + plotH + 0.5) // farther strikes are listed in a note instead
      .map(({ m, y }) => ({ l: { m, y, w: hi > lo ? (m.liquidityUsd - lo) / (hi - lo) : 1 }, y, labelY: y }));
    if (mark != null) {
      const y = geo.y(Math.min(geo.hi, Math.max(geo.lo, mark)));
      items.push({ l: null, y, labelY: y });
    }
    items.sort((a, b) => a.y - b.y);
    // Spread labels (strikes and the mark) so close ones never overlap.
    let prev = -Infinity;
    for (const it of items) {
      it.labelY = Math.max(it.y, prev + LABEL_H);
      prev = it.labelY;
    }
    const over = prev - (PAD.t + plotH + 6);
    if (over > 0) for (const it of items) it.labelY = Math.max(PAD.t, it.labelY - over);
    return {
      lines: items.filter((it) => it.l).map((it) => ({ ...it.l!, labelY: it.labelY })),
      markLabelY: items.find((it) => !it.l)?.labelY ?? null,
    };
  }, [geo, markets, mark, plotH]);
  const hidden = geo ? markets.length - lines.length : 0;

  const path = useMemo(() => {
    if (!geo) return { line: "", area: "" };
    const d = points.map((p, i) => `${i ? "L" : "M"}${geo.x(p[0]).toFixed(1)},${geo.y(p[1]).toFixed(1)}`).join("");
    const last = points[points.length - 1]!;
    return { line: d, area: `${d}L${geo.x(last[0]).toFixed(1)},${PAD.t + plotH}L${geo.x(points[0]![0]).toFixed(1)},${PAD.t + plotH}Z` };
  }, [geo, points, plotH]);

  const cur = cursor != null && geo ? points.reduce((b, p) => (Math.abs(p[0] - cursor) < Math.abs(b[0] - cursor) ? p : b), points[0]!) : null;
  const fmtTime = (t: number) => new Date(t * 1000).toISOString().slice(tf === "24H" ? 5 : 11, 16).replace("T", " ") + " UTC";
  const markY = geo && mark != null ? geo.y(Math.min(geo.hi, Math.max(geo.lo, mark))) : null;
  const up = change24 == null || change24 >= 0;

  return (
    <section className="card-pad mb-6" aria-labelledby="chart-h" data-testid="price-chart">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <h2 id="chart-h" className="t-h3 mr-auto">
          Live price &amp; cover lines
        </h2>
        <span className="num text-[15px] text-bone">{asset}/USD</span>
        <span className="num text-[15px] text-brass-hi" data-testid="chart-mark">{mark != null ? price(mark) : "–"}</span>
        {change24 != null && (
          <span className="num text-[13px]" style={{ color: up ? "#5ad3a4" : "#ff5c4a" }}>
            {up ? "+" : "−"}
            {Math.abs(change24 * 100).toFixed(2)}% 24h
          </span>
        )}
        <div className="flex gap-1" role="group" aria-label="Timeframe">
          {TIMEFRAMES.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tf === t}
              onClick={() => setTf(t)}
              className={`num rounded-full border px-2.5 py-1 text-[12px] transition-colors ${
                tf === t ? "border-brass bg-brass/10 text-brass-hi" : "border-seam text-mist hover:text-bone"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <button type="button" className="t-fine underline-offset-4 hover:underline" aria-expanded={open} aria-controls="chart-body" onClick={() => setOpen((o) => !o)}>
          {open ? "Hide" : "Show"}
        </button>
      </div>

      {open && (
        <div id="chart-body" ref={wrap} className="mt-4">
          {error ? (
            <p className="text-mist">The price chart could not load right now. Cover lines below are unaffected.</p>
          ) : loading || !geo || width === 0 ? (
            <Skeleton className="h-[280px]" />
          ) : (
            <svg
              width={width}
              height={H}
              role="img"
              aria-label={`${asset} price with ${markets.length} cover lines`}
              onPointerMove={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                const px = e.clientX - r.left;
                setCursor(px < PAD.l || px > PAD.l + plotW ? null : geo.t0 + ((px - PAD.l) / plotW) * (geo.t1 - geo.t0));
              }}
              onPointerLeave={() => setCursor(null)}
              style={{ touchAction: "pan-y", display: "block" }}
            >
              <defs>
                <linearGradient id="pc-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#efe9dc" stopOpacity="0.14" />
                  <stop offset="1" stopColor="#efe9dc" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d={path.area} fill="url(#pc-fill)" />
              <path d={path.line} fill="none" stroke="#efe9dc" strokeWidth={1.5} strokeLinejoin="round" />
              {markY != null && (
                <g>
                  <line x1={PAD.l} x2={PAD.l + plotW} y1={markY} y2={markY} stroke="#efe9dc" strokeWidth={1} strokeDasharray="2 4" opacity={0.7} />
                  {!narrow && (
                    <text x={PAD.l + plotW + 8} y={(markLabelY ?? markY) + 4} fontSize={12} fill="#efe9dc" className="num">
                      Mark {price(mark!)}
                    </text>
                  )}
                </g>
              )}
              {lines.map((l) => {
                const on = highlighted === l.m.address;
                const hot = on || (l.m.touched && !l.m.resolved);
                const color = hot ? "#ffd485" : "#e8b04a";
                const label = `${l.m.direction === "down" ? "Down" : "Up"} ${price(l.m.barrier)} (${pct(l.m.yesPrice, 0)})`;
                return (
                  <g
                    key={l.m.address}
                    style={{ cursor: "pointer" }}
                    data-testid="chart-strike"
                    onPointerEnter={() => onHover(l.m.address)}
                    onPointerLeave={() => onHover(null)}
                    onClick={() => onSelect(l.m.address)}
                  >
                    <line x1={PAD.l} x2={PAD.l + plotW} y1={l.y} y2={l.y} stroke="transparent" strokeWidth={16} />
                    <line
                      x1={PAD.l}
                      x2={PAD.l + plotW}
                      y1={l.y}
                      y2={l.y}
                      stroke={color}
                      strokeWidth={on ? 2.5 : 1 + 1.2 * l.w}
                      strokeDasharray="6 5"
                      opacity={on || hot ? 1 : 0.4 + 0.45 * l.w}
                    />
                    {narrow ? (
                      <text x={PAD.l + 4} y={l.y - 4} fontSize={11} fill={color} className="num">
                        {label}
                      </text>
                    ) : (
                      <>
                        <rect x={PAD.l + plotW + 4} y={(l.labelY ?? l.y) - 9} width={padR - 6} height={LABEL_H - 1} rx={3} fill={on ? "rgba(232,176,74,0.18)" : "rgba(232,176,74,0.07)"} />
                        <text x={PAD.l + plotW + 8} y={(l.labelY ?? l.y) + 3} fontSize={11} fill={color} className="num">
                                                    {label}
                        </text>
                      </>
                    )}
                  </g>
                );
              })}
              {cur && (
                <g pointerEvents="none">
                  <line x1={geo.x(cur[0])} x2={geo.x(cur[0])} y1={PAD.t} y2={PAD.t + plotH} stroke="#9fb2b5" strokeWidth={1} opacity={0.5} />
                  <circle cx={geo.x(cur[0])} cy={geo.y(cur[1])} r={3.5} fill="#efe9dc" />
                  <text x={Math.min(geo.x(cur[0]) + 8, PAD.l + plotW - 150)} y={PAD.t + 10} fontSize={11} fill="#9fb2b5" className="num">
                    {price(cur[1])} · {fmtTime(cur[0])}
                  </text>
                </g>
              )}
              <circle cx={geo.x(points[points.length - 1]![0])} cy={geo.y(points[points.length - 1]![1])} r={3.5} fill="#e8b04a" pointerEvents="none" />
            </svg>
          )}
          <p className="t-fine mt-2">{source === "pyth" ? "Pyth oracle price, the same feed that settles these markets." : "Coinbase price for display (the Pyth history feed is unavailable right now); markets still settle on the Pyth oracle."} Dashed gold lines are the cover lines; heavier lines have more liquidity.{hidden > 0 && ` ${hidden} more line${hidden > 1 ? "s sit" : " sits"} outside this price range, see the list below.`}</p>
        </div>
      )}
    </section>
  );
}
