"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { marketName } from "@backstop/core";
import { reducedMotion } from "@/components/EpochRing";
import { useApp } from "@/components/Providers";
import { ConnectPrompt, ErrorNote, PageTitle, Skeleton, Spinner, Stamp, StatusChip, TxStatus } from "@/components/ui";
import { countdown, marketStatus, num, usd, type MarketStatus } from "@/lib/format";
import type { CoverHolding } from "@/lib/data";
import { useAsync, useNow, useTx } from "@/lib/hooks";

const ORDER: Record<MarketStatus, number> = { "resolved-yes": 0, touched: 1, active: 2, awaiting: 3, "resolved-no": 4 };

function subline(st: MarketStatus, endTs: number, now: number): string {
  switch (st) {
    case "active":
      return `Expires in ${countdown(endTs, now)}`;
    case "touched":
      return `Touched. Pays at expiry, in ${countdown(endTs, now)}`;
    case "resolved-yes":
      return "Paid. Ready to claim";
    case "resolved-no":
      return "Expired without a touch";
    default:
      return "Awaiting resolution";
  }
}

function edgeStyle(st: MarketStatus): React.CSSProperties {
  switch (st) {
    case "active":
      return { background: "var(--brass)" };
    case "touched":
    case "resolved-yes":
      return { background: "var(--brass-hi)", boxShadow: "0 0 12px var(--brass)" };
    default:
      return { background: "var(--seam-strong)" };
  }
}

function Figure({ label, value, tone, testId }: { label: string; value: React.ReactNode; tone?: "brass"; testId?: string }) {
  return (
    <div className="min-w-0 px-0 py-3 sm:px-6 sm:py-0 sm:first:pl-0 sm:[&:not(:first-child)]:border-l sm:[&:not(:first-child)]:border-seam [&:not(:first-child)]:border-t [&:not(:first-child)]:border-seam sm:[&:not(:first-child)]:border-t-0">
      <div className="t-label">{label}</div>
      <div className={`t-figure num mt-1.5 ${tone === "brass" ? "text-brass" : "text-bone"}`} data-testid={testId}>
        {value}
      </div>
    </div>
  );
}

function Row({
  h,
  now,
  pending,
  busy,
  onClaim,
  touchedNow,
}: {
  h: CoverHolding;
  now: number;
  pending: boolean;
  busy: boolean;
  onClaim: () => void;
  touchedNow: boolean;
}) {
  const { market, tokens, valueUsd } = h;
  const st = marketStatus(market, now);
  const edge = useRef<HTMLElement>(null);
  const lapsed = st === "resolved-no";

  useEffect(() => {
    const el = edge.current;
    if (!touchedNow || !el || reducedMotion() || !el.animate) return;
    el.animate(
      [
        { boxShadow: "0 0 0 0 rgba(255,212,133,0.7)" },
        { boxShadow: "0 0 0 14px rgba(255,212,133,0)" },
      ],
      { duration: 600, easing: "cubic-bezier(.16,1,.3,1)" },
    );
  }, [touchedNow]);

  return (
    <div
      data-testid="cover-row"
      className={`grid items-center gap-x-[18px] gap-y-1.5 border-b border-seam py-3.5 text-[14.5px] [grid-template-columns:4px_minmax(0,1fr)_auto] md:[grid-template-columns:4px_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_132px] ${lapsed ? "text-fog" : ""}`}
    >
      <i ref={edge as React.RefObject<HTMLElement>} className="self-stretch rounded-[2px]" style={edgeStyle(st)} />
      <div className="min-w-0">
        <Link href={`/markets/${market.address}`} className={`num hover:underline ${lapsed ? "" : "text-bone"}`}>
          {marketName(market.asset, market.direction, market.barrier, market.endTs)}
        </Link>
        <small className={`mt-0.5 block text-[13px] ${lapsed ? "text-fog" : "text-mist"}`}>{subline(st, market.endTs, now)}</small>
      </div>
      <div className="num hidden md:block">
        {num(tokens, 0)} cover
        <small className={`mt-0.5 block text-[13px] ${lapsed ? "text-fog" : "text-mist"}`}>
          {st === "resolved-yes" ? `Pays ${usd(tokens)}` : `Worth ${usd(valueUsd)}`}
        </small>
      </div>
      <div className="hidden md:block">
        <StatusChip status={st} />
      </div>
      <div className="flex justify-end">
        {st === "resolved-yes" ? (
          <button className="btn-primary btn-sm" disabled={pending} data-testid="claim-button" onClick={onClaim}>
            {busy ? (
              <>
                <Spinner /> Claiming
              </>
            ) : (
              <>Claim {usd(tokens)}</>
            )}
          </button>
        ) : st === "active" || st === "touched" ? (
          <Link href={`/markets/${market.address}`} className="btn-ghost btn-sm">
            Sell
          </Link>
        ) : null}
      </div>
      {/* Second line on small screens: amount and status, since the columns are hidden. */}
      <span className="md:hidden" />
      <div className="num col-span-2 flex items-center justify-between gap-3 text-[13px] text-mist md:hidden">
        <span>
          {num(tokens, 0)} cover, {st === "resolved-yes" ? `pays ${usd(tokens)}` : `worth ${usd(valueUsd)}`}
        </span>
        <StatusChip status={st} />
      </div>
    </div>
  );
}

export default function PortfolioPage() {
  const { account, data } = useApp();
  const now = useNow(1000);
  const tx = useTx();
  const [claiming, setClaiming] = useState<string | null>(null);
  const covers = useAsync(async () => (account.address ? data.fetchCovers(account.address) : []), [data, account.address]);

  // Remember each row's previous status so an Active -> Touched change plays the ring once.
  const prev = useRef<Record<string, MarketStatus>>({});
  const [ringed, setRinged] = useState<Record<string, boolean>>({});
  const rows = covers.data ?? [];
  const statuses = rows.map((r) => `${r.market.address}:${marketStatus(r.market, now)}`).join("|");
  useEffect(() => {
    const flips: Record<string, boolean> = {};
    for (const r of rows) {
      const st = marketStatus(r.market, now);
      if (prev.current[r.market.address] === "active" && st === "touched") flips[r.market.address] = true;
      prev.current[r.market.address] = st;
    }
    if (Object.keys(flips).length) setRinged((p) => ({ ...p, ...flips }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statuses]);

  if (!account.address) {
    return (
      <div>
        <PageTitle title="Portfolio" />
        <ConnectPrompt message="Connect a wallet to see the covers you hold." />
      </div>
    );
  }

  const withStatus = rows.map((h) => ({ h, st: marketStatus(h.market, now) }));
  const live = withStatus.filter((r) => r.st === "active" || r.st === "touched");
  const totalValue = rows.reduce((s, r) => s + r.valueUsd, 0);
  const claimable = withStatus.filter((r) => r.st === "resolved-yes").reduce((s, r) => s + r.h.tokens, 0);
  const atRisk = live.reduce((s, r) => s + r.h.tokens, 0);
  const sorted = [...withStatus].sort(
    (a, b) => ORDER[a.st] - ORDER[b.st] || (a.st === "active" ? a.h.market.endTs - b.h.market.endTs : 0),
  );

  return (
    <div>
      <PageTitle title="Portfolio" sub="The cover you hold. Each cover pays 1 USDC if its line is touched before expiry." />

      <div className="mb-8 grid grid-cols-1 sm:grid-cols-4">
        <Figure label="Covers held" value={rows.length} testId="stat-count" />
        <Figure label="Current value" value={usd(totalValue)} testId="stat-value" />
        <Figure label="Pays if touched" value={usd(atRisk)} tone="brass" />
        <Figure label="Ready to claim" value={usd(claimable)} tone={claimable > 0 ? "brass" : undefined} testId="stat-claimable" />
      </div>

      <div className="mb-4 space-y-2">
        <TxStatus
          state={tx.state}
          pendingLabel="Claiming"
          successLabel="Winnings claimed"
          after={
            tx.state.status === "success" ? (
              <span className="relative ml-auto inline-block h-[38px] w-[84px] [&_.stamp]:!right-0 [&_.stamp]:!top-0">
                <Stamp>Paid</Stamp>
              </span>
            ) : null
          }
          onDismiss={tx.reset}
        />
      </div>

      {covers.error && <ErrorNote message={covers.error} />}
      {covers.loading && !covers.data ? (
        <Skeleton className="h-16" />
      ) : rows.length === 0 ? (
        <div className="card-pad flex flex-col items-start gap-4" data-testid="portfolio-empty">
          <p className="text-mist">You hold no cover yet.</p>
          <Link href="/" className="btn-primary">
            Protect a position
          </Link>
        </div>
      ) : (
        <div className="border-t border-seam" data-testid="portfolio-table">
          {sorted.map(({ h }) => (
            <Row
              key={h.market.address}
              h={h}
              now={now}
              pending={tx.state.status === "pending"}
              busy={claiming === h.market.address}
              touchedNow={!!ringed[h.market.address]}
              onClaim={async () => {
                setClaiming(h.market.address);
                await tx.run(() => data.claim(h.market));
                setClaiming(null);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
