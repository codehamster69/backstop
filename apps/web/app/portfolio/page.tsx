"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { reducedMotion } from "@/components/EpochRing";
import { StatsStrip } from "@/components/StatsStrip";
import { useApp } from "@/components/Providers";
import { ConnectPrompt, DevnetWalletNote, ErrorNote, ExplorerLink, PageTitle, Skeleton, Stamp, StatusChip, TxStatus } from "@/components/ui";
import { CopyLink } from "@/components/ShareCoverLink";
import { TxButton } from "@/components/TxButton";
import { EmptyMark } from "@/components/EmptyMark";
import { TransactionHistory } from "@/components/TransactionHistory";
import { PlanSection } from "@/components/PlanSection";
import { countdown, marketStatus, num, usd, type MarketStatus } from "@/lib/format";
import type { CoverHolding, PaidCover, PayoutStatus } from "@/lib/data";
import { INSTANT_PAYOUT } from "@/lib/instantPayout";
import { PaidRow } from "@/components/PaidRow";
import { dateLabel, marketSentence } from "@/lib/marketText";
import { useAsync, useNow, useTx } from "@/lib/hooks";

const ORDER: Record<MarketStatus, number> = { "resolved-yes": 0, touched: 1, active: 2, awaiting: 3, "resolved-no": 4 };

function subline(st: MarketStatus, endTs: number, now: number, payout?: PayoutStatus): string {
  switch (st) {
    case "active":
      return `Before ${dateLabel(endTs)}, in ${countdown(endTs, now)}`;
    case "touched": {
      if (INSTANT_PAYOUT && payout) {
        if (payout.payableNow > 0 && payout.payableNow + 1e-6 < payout.balance)
          return `Touched. ${usd(payout.payableNow)} can be paid now. The rest pays at expiry, ${dateLabel(endTs)}`;
        if (payout.payableNow > 0) return payout.delegated > 0 ? "Touched. Paying to your wallet within a minute" : "Touched. Ready to be paid now";
        if (payout.payable) return `Touched. The vault reserve is used up, so it pays at expiry, ${dateLabel(endTs)}`;
      }
      return `Touched. Pays at expiry, in ${countdown(endTs, now)}`;
    }
    case "resolved-yes":
      return "Touched. Paid at expiry, ready to claim";
    case "resolved-no":
      return `Lapsed at ${dateLabel(endTs)} without a touch`;
    default:
      return `Expired ${dateLabel(endTs)}. Awaiting resolution`;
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

function Row({
  h,
  now,
  pending,
  busy,
  onClaim,
  touchedNow,
  receipt,
  payout,
  onPayNow,
  payingNow,
}: {
  h: CoverHolding;
  now: number;
  pending: boolean;
  busy: boolean;
  onClaim: () => void;
  touchedNow: boolean;
  /** Signature of a claim that just confirmed: the action cell shows the receipt strip instead of the button. */
  receipt?: string;
  /** Payout state for a touched cover (live layer). */
  payout?: PayoutStatus;
  onPayNow: () => void;
  payingNow: boolean;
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
      className={`grid min-h-[72px] items-center gap-x-[18px] gap-y-1.5 border-b border-seam py-3.5 text-[14.5px] [grid-template-columns:4px_minmax(0,1fr)_auto] md:[grid-template-columns:4px_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_132px] ${lapsed ? "text-fog" : ""}`}
    >
      <i ref={edge as React.RefObject<HTMLElement>} className="self-stretch rounded-[2px]" style={edgeStyle(st)} />
      <div className="min-w-0">
        <Link href={`/markets/${market.address}`} className={`num font-medium hover:underline ${lapsed ? "" : "text-bone"}`}>
          {marketSentence(market)}
        </Link>
        <small className={`mt-0.5 block text-[13px] ${lapsed ? "text-fog" : "text-mist"}`}>{subline(st, market.endTs, now, payout)}</small>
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
        {receipt ? (
          <div className="claimed-strip flex items-center gap-3 rounded-paper bg-paper px-3 py-1.5 text-[13px] text-paperink [&_a]:underline [&_a]:underline-offset-[3px]" data-testid="claim-receipt">
            <b className="font-semibold">Claimed</b>
            <ExplorerLink signature={receipt} />
          </div>
        ) : st === "resolved-yes" ? (
          <TxButton
            className="btn-primary btn-sm"
            status={busy ? "pending" : "idle"}
            idle={`Claim ${usd(tokens)}`}
            disabled={pending}
            data-testid="claim-button"
            onClick={onClaim}
          />) : st === "touched" && INSTANT_PAYOUT && payout && payout.payableNow > 0 ? (
          <TxButton
            className="btn-primary btn-sm"
            status={payingNow ? "pending" : "idle"}
            idle={`Get paid ${usd(payout.payableNow)} now`}
            disabled={pending}
            data-testid="payout-button"
            onClick={onPayNow}
          />) : st === "active" || st === "touched" ? (
          <Link href={`/markets/${market.address}`} className="btn-ghost btn-sm">
            Sell cover
          </Link>
        ) : null}
        {(st === "active" || st === "touched") && <CopyLink path={`/c/${market.address}`} />}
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
  // Claimed rows keep their place with a receipt strip even if the refetch no longer lists them.
  const [claimed, setClaimed] = useState<Record<string, { h: CoverHolding; signature: string }>>({});
  const covers = useAsync(async () => (account.address ? data.fetchCovers(account.address) : []), [data, account.address]);
  const [payingNow, setPayingNow] = useState<string | null>(null);
  const [lastAction, setLastAction] = useState<"claim" | "payout">("claim");
  const touchedKey = (covers.data ?? [])
    .filter((r) => marketStatus(r.market, now) === "touched")
    .map((r) => r.market.address)
    .join("|");
  // Delegation and reserve for touched covers, to say what happens next and offer "Get paid now".
  const payouts = useAsync(
    async () => {
      const out: Record<string, PayoutStatus> = {};
      if (!INSTANT_PAYOUT || !account.address) return out;
      for (const h of covers.data ?? []) {
        if (marketStatus(h.market, now) !== "touched") continue;
        out[h.market.address] = await data.fetchPayoutStatus(h.market);
      }
      return out;
    },
    [data, account.address, touchedKey],
  );
  // Covers already paid at the touch leave this wallet, so they come from transaction history.
  const paid = useAsync<PaidCover[]>(
    async () => (INSTANT_PAYOUT && account.address ? data.fetchPaidCovers(account.address) : []),
    [data, account.address, (covers.data ?? []).length],
    { poll: false },
  );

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
      <div className="page">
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
  const kept = Object.values(claimed)
    .filter((c) => !rows.some((r) => r.market.address === c.h.market.address))
    .map((c) => ({ h: c.h, st: "resolved-yes" as MarketStatus }));
  const sorted = [...withStatus, ...kept].sort(
    (a, b) => ORDER[a.st] - ORDER[b.st] || (a.st === "active" ? a.h.market.endTs - b.h.market.endTs : 0),
  );

  return (
    <div className="page">
      <PageTitle title="Portfolio" sub={
          INSTANT_PAYOUT
            ? "The cover you hold. Each cover pays 1 USDC if its line is touched before expiry."
            : "The cover you hold. Each cover pays 1 USDC at expiry if its line was touched before then."
        } />

      <StatsStrip
        items={[
          { label: "Covers held", value: rows.length, count: { value: rows.length, format: (n) => String(Math.round(n)) }, testId: "stat-count" },
          { label: "Current value", value: usd(totalValue), count: { value: totalValue, format: usd }, testId: "stat-value" },
          { label: INSTANT_PAYOUT ? "Pays 1 USDC each if touched" : "Pays at expiry if touched", value: usd(atRisk), count: { value: atRisk, format: usd }, brass: atRisk > 0 },
          { label: "Ready to claim", value: usd(claimable), count: { value: claimable, format: usd, roll: true }, brass: claimable > 0, testId: "stat-claimable" },
        ]}
      />

      <div className="space-y-4">
        {claimable > 0 && <DevnetWalletNote />}
        <TxStatus
          state={tx.state}
          pendingLabel={lastAction === "payout" ? "Getting paid" : "Claiming"}
          successLabel={lastAction === "payout" ? "Paid. The USDC is in your wallet" : "Winnings claimed"}
          after={
            tx.state.status === "success" ? (
              <span className="relative ml-auto inline-block h-[38px] w-[84px] [&_.stamp]:!right-0 [&_.stamp]:!top-0">
                <Stamp>Paid</Stamp>
              </span>
            ) : null
          }
          onDismiss={tx.reset}
        />
      {covers.error && <ErrorNote message={covers.error} />}
      {(paid.data ?? []).length > 0 && (
        <div className="border-t border-seam" data-testid="paid-table">
          {(paid.data ?? []).map((p) => (
            <PaidRow key={p.signature} p={p} />
          ))}
        </div>
      )}
      {covers.loading && !covers.data ? (
        <div className="border-t border-seam" aria-busy="true" aria-label="Loading your covers">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-[72px] border-b border-seam" />
          ))}
        </div>
      ) : rows.length === 0 && (paid.data ?? []).length > 0 ? null : rows.length === 0 ? (
        <div className="card-pad flex flex-col items-start gap-4" data-testid="portfolio-empty">
          <EmptyMark />
          <p className="max-w-[62ch] text-mist">You hold no cover yet. Protect a position and its cover shows up here until it pays or lapses.</p>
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
              receipt={claimed[h.market.address]?.signature}
              payout={payouts.data?.[h.market.address]}
              payingNow={payingNow === h.market.address}
              onPayNow={async () => {
                const status = payouts.data?.[h.market.address];
                if (!status) return;
                setLastAction("payout");
                setPayingNow(h.market.address);
                await tx.run(() => data.payoutNow(h.market, status.payableNow));
                setPayingNow(null);
              }}
              onClaim={async () => {
                setLastAction("claim");
                setClaiming(h.market.address);
                const signature = await tx.run(() => data.claim(h.market));
                if (signature) setClaimed((c) => ({ ...c, [h.market.address]: { h, signature } }));
                setClaiming(null);
              }}
            />
          ))}
        </div>
      )}
      </div>
      <PlanSection />
      <TransactionHistory />
    </div>
  );
}
