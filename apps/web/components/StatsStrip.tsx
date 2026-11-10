import type { ReactNode } from "react";
import { Tick } from "./motion";
import { CountUp } from "./CountUp";

export interface StatsItem {
  label: string;
  value: ReactNode;
  /** Small line under the value. */
  sub?: ReactNode;
  /** Brass value, for payout-like figures. */
  brass?: boolean;
  /** data-testid on the value. */
  testId?: string;
  /** A number to show: it counts up once on first load, then brightens when it changes (Tick), or rolls if `roll`. */
  count?: { value: number; format: (n: number) => string; roll?: boolean };
  /** For a text value polled from the chain: brighten when the text changes. Not for clocks. */
  tick?: boolean;
}

/**
 * One row of figures separated by 1px Seam lines, no boxes.
 * Two columns on a phone (no hairlines), one row with hairlines from 768px.
 */
export function StatsStrip({ items }: { items: StatsItem[] }) {
  return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-6 md:flex md:gap-x-0" data-testid="stats-strip">
      {items.map((it, i) => (
        <div key={it.label} className={`min-w-0 md:pr-10 ${i > 0 ? "md:border-l md:border-seam md:pl-10" : ""}`}>
          <div className="t-label">{it.label}</div>
          <div className={`t-figure num mt-1.5 ${it.brass ? "text-brass" : "text-bone"}`} data-testid={it.testId}>
            {it.count ? (
              <CountUp value={it.count.value} format={it.count.format} roll={it.count.roll} />
            ) : it.tick && (typeof it.value === "string" || typeof it.value === "number") ? (
              <Tick value={it.value} />
            ) : (
              it.value
            )}
          </div>
          {it.sub && <div className="num mt-1 text-[13px] text-mist">{it.sub}</div>}
        </div>
      ))}
    </div>
  );
}
