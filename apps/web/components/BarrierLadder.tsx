"use client";

import { useEffect, useState } from "react";
import type { Asset, TouchMarketView } from "@backstop/core";
import { pct, price } from "@/lib/format";
import { marketSentence } from "@/lib/marketText";

const MID = 150;
const EDGE = 20; // furthest barrier sits this far inside the edge
const SPAN = MID - EDGE;
const MIN_GAP = 13; // minimum distance between label baselines

interface Line {
  m: TouchMarketView;
  y: number;
  weight: number;
  opacity: number;
  labelY: number;
}

function layout(spot: number, markets: TouchMarketView[]): Line[] {
  if (markets.length === 0) return [];
  const reach = Math.max(...markets.map((m) => Math.abs(m.barrier - spot)), 1e-9);
  const liqs = markets.map((m) => m.liquidityUsd);
  const lo = Math.min(...liqs);
  const hi = Math.max(...liqs);
  const lines: Line[] = markets
    .map((m) => {
      const t = hi > lo ? (m.liquidityUsd - lo) / (hi - lo) : 1;
      return {
        m,
        y: MID - ((m.barrier - spot) / reach) * SPAN,
        weight: 1.5 + 1.5 * t,
        opacity: 0.55 + 0.45 * t,
        labelY: 0,
      };
    })
    .sort((a, b) => a.y - b.y);

  // Labels sit above their line; when that would touch an earlier label, drop below the line.
  const taken: number[] = [MID - 5]; // the "Mark" label baseline
  const free = (y: number) => taken.every((t) => Math.abs(t - y) >= MIN_GAP);
  for (const l of lines) {
    const above = l.y - 7;
    const below = l.y + 16;
    l.labelY = free(above) ? above : free(below) ? below : above;
    taken.push(l.labelY);
  }
  return lines;
}

/**
 * Cover lines drawn where they sit in price. The mark price is the middle;
 * Up barriers are above it, Down barriers below. Line weight shows liquidity.
 */
export function BarrierLadder({
  asset,
  spot,
  markets,
  highlighted,
  onHover,
  onSelect,
  intro = false,
}: {
  asset: Asset;
  spot: number;
  markets: TouchMarketView[];
  highlighted: string | null;
  onHover: (address: string | null) => void;
  onSelect: (address: string) => void;
  /** Play the outward draw from the mark once, on first load. */
  intro?: boolean;
}) {
  const lines = layout(spot, markets);
  // The class comes off once the draw has ended, so lines added later (another asset, a new market) do not replay it.
  const [playing, setPlaying] = useState(intro);
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => setPlaying(false), 480 + 40 * lines.length + 100);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);
  const rank = new Map([...lines].sort((a, b) => Math.abs(a.y - MID) - Math.abs(b.y - MID)).map((l, i) => [l.m.address, i]));
  return (
    <>
      <style>{`
        @keyframes lad-draw { from { stroke-dashoffset: 300; } to { stroke-dashoffset: 0; } }
        .lad-line { stroke-dasharray: 300; animation: lad-draw 320ms var(--ease-out) both; }
        .lad:focus { outline: none; }
        .lad:focus-visible .lad-line { stroke: var(--brass-hi); }
        @media (prefers-reduced-motion: reduce) { .lad-line { animation: none; stroke-dasharray: none; } }
      `}</style>
      <svg viewBox="0 0 300 300" role="group" className={`block h-auto w-full overflow-visible ${playing ? "lad-intro" : ""}`} aria-label={`${asset} cover lines above and below the mark price`}>
        <g fontFamily="Geist Variable, Geist, sans-serif" fontSize="12">
          <line x1="0" x2="300" y1={MID} y2={MID} stroke="#efe9dc" strokeWidth="1" />
          <circle cx="8" cy={MID} r="4.5" fill="#efe9dc" />
          <text x="20" y={MID - 5} fill="#efe9dc" className="num">
            Mark {price(spot)}
          </text>
          {lines.map(({ m, y, weight, opacity, labelY }) => {
            const on = highlighted === m.address;
            const hot = on || (m.touched && !m.resolved);
            return (
              <g
                key={m.address}
                className="lad cursor-pointer"
                tabIndex={0}
                role="link"
                aria-label={marketSentence(m)}
                onMouseEnter={() => onHover(m.address)}
                onMouseLeave={() => onHover(null)}
                onFocus={() => onHover(m.address)}
                onBlur={() => onHover(null)}
                onClick={() => onSelect(m.address)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelect(m.address);
                  }
                }}
              >
                <line x1="0" x2="300" y1={y} y2={y} stroke="transparent" strokeWidth="16" />
                <line
                  className="lad-line"
                  data-testid="ladder-line"
                  x1="0"
                  x2="300"
                  y1={y}
                  y2={y}
                  stroke={hot ? "#ffd485" : "#e8b04a"}
                  strokeWidth={on ? 4 : weight}
                  opacity={on || hot ? 1 : opacity}
                  style={{ animationDelay: `${(rank.get(m.address) ?? 0) * 40}ms`, ["--dy" as string]: `${MID - y}px`, filter: m.touched && !m.resolved ? "drop-shadow(0 0 4px #e8b04a)" : undefined }}
                />
                <text x="0" y={labelY} fill="#9fb2b5" className="num lad-text" style={{ animationDelay: `${(rank.get(m.address) ?? 0) * 40}ms`, ["--dy" as string]: `${MID - y}px` }}>
                  {m.direction === "down" ? "Down" : "Up"} {price(m.barrier)}
                </text>
                <text x="300" y={labelY} fill="#ffd485" textAnchor="end" className="num lad-text" style={{ animationDelay: `${(rank.get(m.address) ?? 0) * 40}ms`, ["--dy" as string]: `${MID - y}px` }}>
                  {pct(m.yesPrice, 0)}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
    </>
  );
}
