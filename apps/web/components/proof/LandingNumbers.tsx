"use client";

// The one sourced number under the hero, and the wick report table behind it.
import { Reveal } from "@/components/motion";
import { wick, wickRow, wickSentence } from "@/lib/wickReport";

export function OpeningNumber() {
  const r = wickRow("SOL", "long", 20);
  return (
    <div className="mb-8 mt-2 max-w-[70ch]" data-testid="opening-number">
      <p className="font-display text-[21px] leading-snug text-bone sm:text-[24px]">{wickSentence(r)}</p>
      <p className="t-fine mt-3">
        Pyth 1-minute history, {wick.window.days} days to {wick.window.lastOpenUtc.slice(0, 10)}. Liquidation set at 1/leverage less a 1% maintenance allowance, a simplification.{" "}
        <a className="underline underline-offset-4" href="#wick-report">See the full report</a>.
      </p>
      <p className="t-fine mt-1.5">
        Solana perpetual futures traded a record $147 billion in Q2 2026 (
        <a className="underline underline-offset-4" href="https://cryptobriefing.com/solana-record-perps-trading-volume-q2-2026/" target="_blank" rel="noreferrer">Crypto Briefing, 2 Jul 2026</a>
        ).
      </p>
    </div>
  );
}

const pctText = (n: number) => `${(n * 100).toFixed(n < 0.1 ? 2 : 1)}%`;

export function WickReport() {
  const rows = wick.rows.filter((r) => r.leverage >= 10 || r.touched > 0);
  return (
    <section id="wick-report" aria-label="Wick report" className="mt-14" data-testid="wick-report">
      <Reveal>
        <h2 className="t-title mb-2">The wick report</h2>
        <p className="mb-5 max-w-[66ch] text-mist">
          A position opened at 08:00 UTC every day for {wick.window.days} days, long and short, at 5x, 10x and 20x. How often did the price reach the liquidation line within 24 hours, and was it back an hour later? Last column: what a daily cover at Backstop&apos;s model price would have cost against what it would have paid out, per $1 of cover.
        </p>
      </Reveal>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[640px] text-left text-[14px] num">
          <thead className="t-label">
            <tr className="border-b border-seam">
              {["Position", "Days hit", "Back after 1h", "Back after 24h", "Avg daily cover cost", "Cost / paid out"].map((h) => (
                <th key={h} className="px-4 py-3 font-normal">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.asset}${r.side}${r.leverage}`} className="border-b border-seam last:border-0">
                <td className="px-4 py-2.5 text-bone">{r.asset} {r.side} {r.leverage}x</td>
                <td className="px-4 py-2.5">{r.touched} of {r.days}</td>
                <td className="px-4 py-2.5">{r.touched ? `${r.backIn1h} of ${r.touched}` : "–"}</td>
                <td className="px-4 py-2.5">{r.touched ? `${r.backIn24h} of ${r.touched}` : "–"}</td>
                <td className="px-4 py-2.5">{pctText(r.avgPremiumPerUsd)}</td>
                <td className="px-4 py-2.5">{`$${r.premiumsPaid.toFixed(2)} / $${r.coverPaid.toFixed(2)}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="t-fine mt-3 max-w-[80ch] list-disc space-y-1 pl-5">
        {wick.method.map((m) => <li key={m}>{m}</li>)}
        <li>Cover is insurance, so over a quiet window it can cost more than it pays; rows that paid more than they cost rest on a handful of touches in a short sample. Generated {wick.generatedAt.slice(0, 10)} by scripts/wick-report.ts. Source: {wick.source}.</li>
      </ul>
    </section>
  );
}
