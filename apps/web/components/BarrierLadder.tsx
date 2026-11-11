"use client";

import { useEffect, useState } from "react";
import type { Asset, TouchMarketView } from "@backstop/core";
import { pct, price } from "@/lib/format";
import { marketSentence } from "@/lib/marketText";

/**
 * Cover lines as an ordered list: Up strikes on top (highest first), the mark in the middle,
 * Down strikes below (closest first). Rows have a fixed height, so labels can never overlap
 * however close the strikes are; the line weight in each row shows liquidity.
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
  const ups = markets.filter((m) => m.direction !== "down").sort((a, b) => b.barrier - a.barrier);
  const downs = markets.filter((m) => m.direction === "down").sort((a, b) => b.barrier - a.barrier);
  const liqs = markets.map((m) => m.liquidityUsd);
  const lo = Math.min(...liqs);
  const hi = Math.max(...liqs);
  // The class comes off once the draw has ended, so lines added later do not replay it.
  const [playing, setPlaying] = useState(intro);
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => setPlaying(false), 400 + 40 * markets.length + 100);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  // Delay by distance from the mark, so the draw runs outward.
  const rank = new Map(
    [...markets].sort((a, b) => Math.abs(a.barrier - spot) - Math.abs(b.barrier - spot)).map((m, i) => [m.address, i]),
  );

  const row = (m: TouchMarketView) => {
    const on = highlighted === m.address;
    const hot = on || (m.touched && !m.resolved);
    const t = hi > lo ? (m.liquidityUsd - lo) / (hi - lo) : 1;
    const dist = ((m.barrier - spot) / spot) * 100;
    return (
      <li key={m.address}>
        <div
          className="lad grid h-9 cursor-pointer grid-cols-[minmax(0,auto)_1fr_auto] items-center gap-3 rounded-sm px-1"
          style={{ background: on ? "rgba(232,176,74,0.08)" : undefined }}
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
          <span className="num whitespace-nowrap text-[13px] text-[#9fb2b5]">
            {m.direction === "down" ? "Down" : "Up"} {price(m.barrier)}
            <span className="ml-2 text-[11px] opacity-70">{dist >= 0 ? "+" : "−"}{Math.abs(dist).toFixed(1)}%</span>
          </span>
          <span className="flex h-full items-center">
            <span
              className="lad-line block w-full rounded-full"
              data-testid="ladder-line"
              style={{
                height: on ? 4 : 1.5 + 1.5 * t,
                background: hot ? "#ffd485" : "#e8b04a",
                opacity: on || hot ? 1 : 0.55 + 0.45 * t,
                animationDelay: `${(rank.get(m.address) ?? 0) * 40}ms`,
                boxShadow: m.touched && !m.resolved ? "0 0 6px #e8b04a" : undefined,
              }}
            />
          </span>
          <span className="num text-[13px] text-[#ffd485]">{pct(m.yesPrice, 0)}</span>
        </div>
      </li>
    );
  };

  return (
    <>
      <style>{`
        @keyframes lad-draw { from { transform: scaleX(0); opacity: 0; } to { transform: none; } }
        .lad-intro .lad-line { transform-origin: left; animation: lad-draw 360ms var(--ease-out) both; }
        .lad:focus { outline: none; }
        .lad:focus-visible { box-shadow: inset 0 0 0 1px var(--brass-hi); }
        @media (prefers-reduced-motion: reduce) { .lad-intro .lad-line { animation: none; } }
      `}</style>
      <div role="group" className={playing ? "lad-intro" : ""} aria-label={`${asset} cover lines above and below the mark price`}>
        <ul className="m-0 list-none p-0">{ups.map(row)}</ul>
        <div className="my-1 flex h-9 items-center gap-3 border-y border-[#efe9dc]/40 px-1">
          <span className="h-2.5 w-2.5 rounded-full bg-[#efe9dc]" aria-hidden />
          <span className="num text-[13px] text-[#efe9dc]">Mark {price(spot)}</span>
        </div>
        <ul className="m-0 list-none p-0">{downs.map(row)}</ul>
      </div>
    </>
  );
}
