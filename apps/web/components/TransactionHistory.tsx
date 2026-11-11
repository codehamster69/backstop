"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { TouchMarketView } from "@backstop/core";
import { useApp } from "@/components/Providers";
import { ErrorNote, Skeleton } from "@/components/ui";
import { CLUSTER, DATA_MODE, solscanTxUrl } from "@/lib/config";
import { num, shortAddr } from "@/lib/format";
import { marketSentence } from "@/lib/marketText";
import { useAsync, useNow } from "@/lib/hooks";
import { toCsv } from "@/lib/history/csv";
import type { HistoryKind, HistoryRecord } from "@/lib/history/parse";
import { timeAgo, utcStamp } from "@/lib/history/time";
import { useBackstopHistory } from "@/lib/history/useBackstopHistory";

type Filter = "all" | "covers" | "underwriting" | "claims";

const FILTERS: { id: Filter; label: string; kinds: HistoryKind[] }[] = [
  { id: "all", label: "All", kinds: ["buy", "sell", "claim", "lapsed", "underwrite", "withdraw"] },
  { id: "covers", label: "Covers", kinds: ["buy", "sell"] },
  { id: "underwriting", label: "Underwriting", kinds: ["underwrite", "withdraw"] },
  { id: "claims", label: "Claims & Expiries", kinds: ["claim", "lapsed"] },
];

const ACTION: Record<HistoryKind, { label: string; tone: string }> = {
  buy: { label: "Buy Cover", tone: "tag-brass" },
  sell: { label: "Sell Cover", tone: "tag-quiet" },
  claim: { label: "Claim Payout", tone: "text-tide border-tide/50" },
  lapsed: { label: "Lapsed", tone: "text-fog" },
  underwrite: { label: "Underwrite", tone: "tag-brass" },
  withdraw: { label: "Withdraw", tone: "tag-quiet" },
};

const TOKEN = CLUSTER === "devnet" ? "mUSDC" : "USDC";

/** "-21.00 mUSDC", "+23.18 mUSDC", "0.00 mUSDC". */
export function signedAmount(n: number): string {
  const v = Math.abs(n) < 0.005 ? 0 : n;
  return `${v > 0 ? "+" : v < 0 ? "-" : ""}${num(Math.abs(v))} ${TOKEN}`;
}

function size(r: HistoryRecord): string {
  const unit = r.kind === "underwrite" || r.kind === "withdraw" ? "vault shares" : r.tokens === 1 ? "cover" : "covers";
  const base = `${num(r.tokens, r.tokens % 1 === 0 ? 0 : 2)} ${unit}`;
  return r.price !== undefined ? `${base} @ ${num(r.price)} ${TOKEN}` : base;
}

export function TransactionHistory() {
  const { account, data } = useApp();
  const history = useBackstopHistory(account.address, data);
  const now = useNow(30_000);
  const [filter, setFilter] = useState<Filter>("all");
  const markets = useAsync(async () => data.fetchTouchMarkets(), [data], { poll: false });

  const byPm = useMemo(() => new Map<string, TouchMarketView>((markets.data ?? []).map((m) => [m.pmMarket, m])), [markets.data]);
  const label = (r: HistoryRecord) => {
    if (!r.market) return r.kind === "underwrite" ? "Backstop vault deposit" : "Backstop vault withdrawal";
    const m = byPm.get(r.market);
    return m ? marketSentence(m) : `Market ${shortAddr(r.market)}`;
  };
  const link = (r: HistoryRecord) => (DATA_MODE === "live" ? solscanTxUrl(r.signature) : undefined);

  const kinds = FILTERS.find((f) => f.id === filter)!.kinds;
  const rows = history.records.filter((r) => kinds.includes(r.kind));

  function exportCsv() {
    const csv = toCsv(rows.map((record) => ({ record, action: ACTION[record.kind].label, market: label(record), url: link(record) ?? "" })));
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `backstop-history-${CLUSTER}-${shortAddr(account.address ?? "wallet", 4)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <section className="mt-10 space-y-4" data-testid="tx-history" aria-labelledby="tx-history-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="tx-history-title" className="t-title">
            Transaction history
          </h2>
          <p className="mt-2 max-w-[62ch] text-mist">Every buy, sale, claim and vault action from this wallet, read from the chain.</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost btn-sm" onClick={history.refresh} disabled={history.refreshing || history.loading} data-testid="tx-refresh">
            {history.refreshing ? "Refreshing" : "Refresh"}
          </button>
          <button className="btn-ghost btn-sm" onClick={exportCsv} disabled={rows.length === 0} data-testid="tx-export">
            Export CSV
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter history">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`chip cursor-pointer ${filter === f.id ? "tag-brass" : "tag-quiet hover:text-bone"}`}
            data-testid={`tx-filter-${f.id}`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {history.error && <ErrorNote message={history.error} onRetry={history.refresh} />}
      {history.incomplete && !history.error && (
        <p className="t-fine" data-testid="tx-incomplete">
          A few transactions could not be read yet. They load on the next refresh.
        </p>
      )}

      {history.loading ? (
        <div className="border-t border-seam" aria-busy="true" aria-label="Loading your history">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[64px] border-b border-seam" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="card-pad" data-testid="tx-empty">
          <p className="text-mist">
            {history.records.length === 0 ? "No protocol history found for this wallet." : "Nothing in this filter yet."}
          </p>
          {history.records.length === 0 && !history.exhausted && !history.error && (
            <button className="btn-ghost btn-sm mt-3" onClick={history.loadOlder} disabled={history.loadingOlder}>
              {history.loadingOlder ? "Searching" : "Search older transactions"}
            </button>
          )}
        </div>
      ) : (
        <div className="border-t border-seam" data-testid="tx-list">
          {rows.map((r) => {
            const a = ACTION[r.kind];
            const href = link(r);
            const m = r.market ? byPm.get(r.market) : undefined;
            return (
              <div
                key={r.signature}
                data-testid="tx-row"
                className="grid items-center gap-x-4 gap-y-1.5 border-b border-seam py-3.5 text-[14.5px] [grid-template-columns:minmax(0,1fr)_auto] md:[grid-template-columns:128px_minmax(0,1.6fr)_minmax(0,1fr)_132px_72px_28px]"
              >
                <span className={`chip order-1 w-fit md:order-none ${a.tone}`}>{a.label}</span>
                <div className="num order-3 col-span-2 min-w-0 md:order-none md:col-span-1">
                  {m ? (
                    <Link href={`/markets/${m.address}`} className="font-medium text-bone hover:underline">
                      {label(r)}
                    </Link>
                  ) : (
                    <span className="font-medium text-bone">{label(r)}</span>
                  )}
                  <small className="mt-0.5 block text-[13px] text-mist md:hidden">{size(r)}</small>
                </div>
                <div className="num hidden text-mist md:block">{size(r)}</div>
                <div className={`num order-2 whitespace-nowrap justify-self-end text-right font-medium md:order-none ${r.usdc > 0.004 ? "text-tide" : r.usdc < -0.004 ? "text-bone" : "text-fog"}`} data-testid="tx-net">
                  {signedAmount(r.usdc)}
                </div>
                <div className="num hidden text-right text-[13px] text-mist md:block" title={r.blockTime ? utcStamp(r.blockTime) : undefined}>
                  {r.blockTime ? timeAgo(r.blockTime, now) : "–"}
                </div>
                <div className="hidden justify-self-end md:block">
                  {href ? (
                    <a href={href} target="_blank" rel="noreferrer" aria-label="View on Solscan" title="View on Solscan" className="text-mist hover:text-bone" data-testid="tx-link">
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
                        <path d="M9 2h5v5M14 2 7.5 8.5M12 9.5V13a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3.5" />
                      </svg>
                    </a>
                  ) : null}
                </div>
                {/* Small screens: time and proof on one quiet line under the card. */}
                <div className="order-4 col-span-2 flex items-center justify-between text-[13px] text-fog md:hidden">
                  <span title={r.blockTime ? utcStamp(r.blockTime) : undefined}>{r.blockTime ? `${timeAgo(r.blockTime, now)} · ${utcStamp(r.blockTime)}` : "–"}</span>
                  {href && (
                    <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-[3px]" data-testid="tx-link-mobile">
                      Solscan
                    </a>
                  )}
                </div>
              </div>
            );
          })}
          {!history.exhausted && (
            <div className="pt-4">
              <button className="btn-ghost btn-sm" onClick={history.loadOlder} disabled={history.loadingOlder} data-testid="tx-older">
                {history.loadingOlder ? "Loading" : "Show older"}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
