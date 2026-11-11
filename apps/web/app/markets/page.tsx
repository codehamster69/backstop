"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import type { Asset, TouchMarketView } from "@backstop/core";
import { BarrierLadder } from "@/components/BarrierLadder";
import { PriceChart } from "@/components/PriceChart";
import { ProbBar } from "@/components/MarketBits";
import { useApp } from "@/components/Providers";
import { StatsStrip } from "@/components/StatsStrip";
import { useFlip } from "@/components/useFlip";
import { Arrive, useFirstVisit } from "@/components/motion";
import { AssetIcon, ErrorNote, PageTitle, Skeleton, StatusChip } from "@/components/ui";
import { countdown, distanceFrac, marketStatus, usd, type MarketStatus } from "@/lib/format";
import { dateLabel, marketSentence, signedPct } from "@/lib/marketText";
import { useAsync, useNow } from "@/lib/hooks";

const ASSETS = ["All", "SOL", "BTC", "ETH"] as const;
type AssetFilter = (typeof ASSETS)[number];
const STATUSES = ["Active", "Touched", "Resolved", "All"] as const;
type StatusFilter = (typeof STATUSES)[number];

/** Markets that share a cover line (same asset, side and price) but differ in expiry draw one ladder line. */
const lineKey = (m: TouchMarketView) => `${m.asset}-${m.direction}-${m.barrier}`;

const ORDER: Record<MarketStatus, number> = { active: 0, touched: 1, awaiting: 2, "resolved-yes": 3, "resolved-no": 3 };

function Toggles<T extends string>({ options, value, onChange, label }: { options: readonly T[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="flex items-center gap-5" role="group" aria-label={label}>
      <span className="t-label">{label}</span>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          aria-pressed={value === o}
          onClick={() => onChange(o)}
          className={`relative py-1.5 text-[14.5px] transition-colors after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:origin-left after:bg-brass after:transition-transform after:duration-300 after:ease-out ${
            value === o ? "text-bone after:scale-x-100" : "text-mist after:scale-x-0 hover:text-bone"
          }`}
        >
          {o}
        </button>
      ))}
    </div>
  );
}

export default function MarketsPage() {
  const { data } = useApp();
  const now = useNow(1000);
  const router = useRouter();
  const [asset, setAsset] = useState<AssetFilter>("SOL");
  const [status, setStatus] = useState<StatusFilter>("Active");
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const markets = useAsync(() => data.fetchTouchMarkets(), [data]);
  const spots = useAsync(() => data.getSpotPrices(), [data]);
  const covers = useAsync(async () => (data.getCoversOutstanding ? data.getCoversOutstanding() : null), [data]);
  const firstVisit = useFirstVisit("markets");
  const tbody = useRef<HTMLTableSectionElement>(null);

  const rows = useMemo(() => {
    const list = (markets.data ?? []).filter((m) => {
      if (asset !== "All" && m.asset !== asset) return false;
      const st = marketStatus(m, now);
      if (status === "Active") return st === "active";
      if (status === "Touched") return st === "touched" || st === "awaiting";
      if (status === "Resolved") return st === "resolved-yes" || st === "resolved-no";
      return true;
    });
    return list.sort(
      (a: TouchMarketView, b: TouchMarketView) =>
        ORDER[marketStatus(a, now)] - ORDER[marketStatus(b, now)] || a.endTs - b.endTs || a.asset.localeCompare(b.asset) || a.barrier - b.barrier,
    );
  }, [markets.data, asset, status, now]);

  const all = markets.data ?? [];
  const open = all.filter((m) => !m.resolved);
  const liquidity = open.reduce((s, m) => s + m.liquidityUsd, 0);
  const ladderAsset: Asset = asset === "All" ? rows[0]?.asset ?? "SOL" : asset;
  const ladderMarkets = Array.from(
    all
      .filter((m) => {
        if (m.asset !== ladderAsset) return false;
        const st = marketStatus(m, now);
        return st === "active" || st === "touched";
      })
      .sort((a, b) => b.endTs - a.endTs) // later expiries first, so the soonest one wins the map below
      .reduce((acc, m) => acc.set(lineKey(m), m), new Map<string, TouchMarketView>())
      .values(),
  );
  const ladderHighlight = ladderMarkets.find((m) => lineKey(m) === highlighted)?.address ?? null;
  const ladderSpot = spots.data?.[ladderAsset];
  useFlip(tbody, 40);

  return (
    <div className="page">
      <PageTitle
        title="Markets"
        sub="Every cover line listed right now. The touch probability is what the market charges for one dollar of cover."
      />

      {markets.data ? (
        <StatsStrip
          items={[
            { label: "Markets", value: open.length, count: { value: open.length, format: (n) => String(Math.round(n)) } },
            { label: "Total liquidity", value: usd(liquidity, 0), count: { value: liquidity, format: (n) => usd(n, 0) } },
            ...(covers.data != null ? [{ label: "Covers outstanding", value: usd(covers.data, 0), count: { value: covers.data, format: (n: number) => usd(n, 0) } }] : []),
          ]}
        />
      ) : (
        !markets.error && <Skeleton className="h-[55px]" />
      )}

      <div>
      <div className="mb-5 flex flex-wrap gap-x-10 gap-y-2">
        <Toggles options={ASSETS} value={asset} onChange={setAsset} label="Assets" />
        <Toggles options={STATUSES} value={status} onChange={setStatus} label="Status" />
      </div>

      {markets.error && <ErrorNote message={markets.error} />}
      {markets.error ? null : (
        <Arrive ready={!!markets.data} skeleton={<Skeleton className="h-[900px]" />}>
        <>
        <PriceChart
          asset={ladderAsset}
          markets={ladderMarkets}
          highlighted={ladderHighlight}
          onHover={(a) => setHighlighted(a ? lineKey(ladderMarkets.find((m) => m.address === a)!) : null)}
          onSelect={(a) => router.push(`/markets/${a}`)}
        />
        <div className="grid gap-6 xl:grid-cols-12">
          <section className="card-pad xl:col-span-4 xl:self-start" aria-labelledby="ladder-h">
            <h2 id="ladder-h" className="t-h3">
              {ladderAsset} cover lines
            </h2>
            <p className="t-fine mb-5 mt-1">One row per strike, soonest expiry shown, ordered by price around the mark. Heavier lines have more liquidity.</p>
            {ladderSpot === undefined ? (
              <Skeleton className="h-72" />
            ) : ladderMarkets.length === 0 ? (
              <p className="text-mist">No active cover lines for {ladderAsset}.</p>
            ) : (
              <BarrierLadder
                intro={firstVisit}
                asset={ladderAsset}
                spot={ladderSpot}
                markets={ladderMarkets}
                highlighted={ladderHighlight}
                onHover={(a) => setHighlighted(a ? lineKey(ladderMarkets.find((m) => m.address === a)!) : null)}
                onSelect={(a) => router.push(`/markets/${a}`)}
              />
            )}
          </section>

          <div className="card min-w-0 xl:col-span-8">
            <div className="overflow-x-auto px-6 pb-2 pt-5">
              <table className="w-full min-w-[640px]" data-testid="markets-table">
                <thead>
                  <tr>
                    <th className="th">Market</th>
                    <th className="th whitespace-nowrap">From mark</th>
                    <th className="th whitespace-nowrap">Touch probability</th>
                    <th className="th">Liquidity</th>
                    <th className="th whitespace-nowrap">Expires in</th>
                    <th className="th">Status</th>
                  </tr>
                </thead>
                <tbody ref={tbody} className={firstVisit ? "arrive-list" : undefined}>
                  {rows.map((m) => {
                    const st = marketStatus(m, now);
                    const spot = spots.data?.[m.asset];
                    return (
                      <tr
                        key={m.address}
                        className={`mrow cursor-pointer transition-colors hover:bg-hull2 ${highlighted === lineKey(m) ? "bg-hull2" : ""}`}
                        data-flip={m.address}
                        data-hot={highlighted === lineKey(m)}
                        onClick={() => router.push(`/markets/${m.address}`)}
                        onMouseEnter={() => setHighlighted(lineKey(m))}
                        onMouseLeave={() => setHighlighted(null)}
                        onFocus={() => setHighlighted(lineKey(m))}
                        onBlur={() => setHighlighted(null)}
                        data-testid="market-row"
                      >
                        <td className="td">
                          <Link href={`/markets/${m.address}`} className="flex items-center gap-3 whitespace-nowrap font-medium" onClick={(e) => e.stopPropagation()}>
                            <AssetIcon asset={m.asset} size={28} />
                            {marketSentence(m)}
                          </Link>
                        </td>
                        <td className="td num text-mist">{spot ? signedPct(distanceFrac(spot, m.barrier)) : "–"}</td>
                        <td className="td">
                          <ProbBar p={m.yesPrice} grow={firstVisit} />
                        </td>
                        <td className="td num">{usd(m.liquidityUsd, 0)}</td>
                        <td className="td">
                          <div className="num">{now < m.endTs ? countdown(m.endTs, now) : "Expired"}</div>
                          <div className="t-fine whitespace-nowrap">{dateLabel(m.endTs)}</div>
                        </td>
                        <td className="td">
                          <StatusChip status={st} />
                        </td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 && (
                    <tr>
                      <td className="td py-8 text-mist" colSpan={6}>
                        No markets match these filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        </>
        </Arrive>
      )}
      </div>
    </div>
  );
}
