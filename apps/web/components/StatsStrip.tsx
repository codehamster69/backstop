import type { ReactNode } from "react";

export interface StatsItem {
  label: string;
  value: ReactNode;
  /** Small line under the value. */
  sub?: ReactNode;
  /** Brass value, for payout-like figures. */
  brass?: boolean;
  /** data-testid on the value. */
  testId?: string;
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
            {it.value}
          </div>
          {it.sub && <div className="num mt-1 text-[13px] text-mist">{it.sub}</div>}
        </div>
      ))}
    </div>
  );
}
