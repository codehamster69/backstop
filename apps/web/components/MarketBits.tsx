import { pct } from "@/lib/format";

/** Touch probability: a 2px track with a 4px Brass fill, then the percentage. */
export function ProbBar({ p }: { p: number }) {
  return (
    <span className="prob num">
      <i style={{ "--p": `${Math.round(p * 100)}%` } as React.CSSProperties} aria-hidden />
      {pct(p, 0)}
    </span>
  );
}
