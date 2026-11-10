"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { Asset, TouchMarketView } from "@backstop/core";
import { ProbBar } from "@/components/MarketBits";
import { useApp } from "@/components/Providers";
import { AssetIcon, DirectionChip, ErrorNote, PageTitle, Skeleton, StatusChip } from "@/components/ui";
import { countdown, dateTime, distanceFrac, marketStatus, pct, price, usd, type MarketStatus } from "@/lib/format";
import { useAsync, useNow } from "@/lib/hooks";

const ASSETS: (Asset | "all")[] = ["all", "SOL", "BTC", "ETH"];
const STATUSES = ["all", "active", "touched", "resolved"] as const;
type StatusFilter = (typeof STATUSES)[number];

const ORDER: Record<MarketStatus, number> = { active: 0, touched: 1, awaiting: 2, "resolved-yes": 3, "resolved-no": 3 };

function Pills<T extends string>({ options, value, onChange, label }: { options: readonly T[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="inline-flex gap-1 rounded-lg border border-line bg-panel p-1" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o}
          aria-pressed={value === o}
          onClick={() => onChange(o)}
          className={`rounded-md px-3 py-1 text-sm capitalize ${value === o ? "bg-raised text-ink" : "text-dim hover:text-ink"}`}
        >
          {o === "all" ? `All ${label.toLowerCase()}` : o}
        </button>
      ))}
    </div>
  );
}

export default function MarketsPage() {
  const { data } = useApp();
  const now = useNow(1000);
  const router = useRouter();
  const [asset, setAsset] = useState<Asset | "all">("all");
  const [status, setStatus] = useState<StatusFilter>("active");
  const markets = useAsync(() => data.fetchTouchMarkets(), [data]);
  const spots = useAsync(() => data.getSpotPrices(), [data]);

  const rows = useMemo(() => {
    const list = (markets.data ?? []).filter((m) => {
      if (asset !== "all" && m.asset !== asset) return false;
      const st = marketStatus(m, now);
      if (status === "active") return st === "active";
      if (status === "touched") return st === "touched" || st === "awaiting";
      if (status === "resolved") return st === "resolved-yes" || st === "resolved-no";
      return true;
    });
    return list.sort(
      (a: TouchMarketView, b: TouchMarketView) =>
        ORDER[marketStatus(a, now)] - ORDER[marketStatus(b, now)] || a.endTs - b.endTs || a.asset.localeCompare(b.asset) || a.barrier - b.barrier,
    );
  }, [markets.data, asset, status, now]);

  return (
    <div>
      <PageTitle
        title="Markets"
        sub="Every touch market the keeper has listed. YES pays 1 USDC if the Pyth price touches the barrier before expiry, so its price is the market's implied touch probability."
      />
      <div className="mb-4 flex flex-wrap gap-3">
        <Pills options={ASSETS} value={asset} onChange={setAsset} label="Assets" />
        <Pills options={STATUSES} value={status} onChange={setStatus} label="Status" />
      </div>

      {markets.error && <ErrorNote message={markets.error} />}
      {markets.loading && !markets.data ? (
        <Skeleton className="h-96" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[820px]" data-testid="markets-table">
            <thead className="border-b border-line">
              <tr>
                <th className="th">Market</th>
                <th className="th">Direction</th>
                <th className="th">Barrier</th>
                <th className="th">Expiry</th>
                <th className="th">Touch probability</th>
                <th className="th text-right">Liquidity</th>
                <th className="th">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {rows.map((m) => {
                const st = marketStatus(m, now);
                const spot = spots.data?.[m.asset];
                return (
                  <tr
                    key={m.address}
                    className="cursor-pointer transition hover:bg-raised/60"
                    onClick={() => router.push(`/markets/${m.address}`)}
                    data-testid="market-row"
                  >
                    <td className="td">
                      <Link href={`/markets/${m.address}`} className="flex items-center gap-2.5 font-medium" onClick={(e) => e.stopPropagation()}>
                        <AssetIcon asset={m.asset} size={24} />
                        {m.asset}
                      </Link>
                    </td>
                    <td className="td"><DirectionChip direction={m.direction} /></td>
                    <td className="td num">
                      {price(m.barrier)}
                      {spot && <span className="ml-2 text-xs text-dim">{pct(distanceFrac(spot, m.barrier), 0)}</span>}
                    </td>
                    <td className="td">
                      <div className="num">{countdown(m.endTs, now)}</div>
                      <div className="text-xs text-faint">{dateTime(m.endTs)}</div>
                    </td>
                    <td className="td">
                      <ProbBar p={m.yesPrice} />
                    </td>
                    <td className="td num text-right">{usd(m.liquidityUsd, 0)}</td>
                    <td className="td"><StatusChip status={st} /></td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr>
                  <td className="td py-10 text-center text-dim" colSpan={7}>
                    No markets match these filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
