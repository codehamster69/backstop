import { pct } from "@/lib/format";

/** Probability as a number plus a thin bar. */
export function ProbBar({ p }: { p: number }) {
  return (
    <div className="flex items-center gap-2">
      <span className="num w-12 text-right">{pct(p, 0)}</span>
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-line" aria-hidden>
        <div className="h-full rounded-full bg-mint" style={{ width: `${Math.round(p * 100)}%` }} />
      </div>
    </div>
  );
}
