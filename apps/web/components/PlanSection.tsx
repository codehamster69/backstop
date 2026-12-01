"use client";

// "Keep me covered" plan rows (on /plan) and the Portfolio section with each renewal and payout.

import { useState } from "react";
import Link from "next/link";
import { PublicKey } from "@solana/web3.js";
import type { PlanActivity, PlanView } from "@backstop/sdk";
import { useApp } from "./Providers";
import { ExplorerLink, TxStatus } from "./ui";
import { useAsync, useNow, useTx } from "@/lib/hooks";
import { pct, usd } from "@/lib/format";
import { dateLabel } from "@/lib/marketText";
import { approvalUsd, renewalsLeft } from "@/lib/plans";

export function PlanRows({ plans }: { plans: PlanView[] }) {
  const { data } = useApp();
  const now = useNow(30_000);
  const tx = useTx();
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <div className="border-t border-seam">
      {plans.map((p) => {
        const left = renewalsLeft(p.endTs, now);
        const status = !p.active ? "Stopped" : left === 0 ? "Finished" : p.lastEndTs > now ? `Covered to ${dateLabel(p.lastEndTs)}` : "Renewing";
        return (
          <div key={p.address} className="flex flex-wrap items-center justify-between gap-3 border-b border-seam py-3" data-testid="plan-row">
            <div className="min-w-0">
              <div className="text-bone">
                {p.asset} {p.direction === "down" ? "long" : "short"}: {usd(p.coverUsd)} a day, line {pct(p.distancePct)} {p.direction === "down" ? "below" : "above"} spot
              </div>
              <div className="t-fine">
                {status}. {p.renewals} renewal{p.renewals === 1 ? "" : "s"}, {usd(p.totalPremiumUsd)} spent. Budget {usd(p.maxPremiumUsd)}/day until {dateLabel(p.endTs)}.
              </div>
            </div>
            {p.active && (
              <button
                className="btn"
                disabled={tx.state.status === "pending"}
                onClick={async () => {
                  setBusy(p.address);
                  await tx.run(async () => {
                    const [sdk, client] = await Promise.all([import("@backstop/sdk"), data.backstop!()]);
                    const keep = approvalUsd({ maxPremiumUsd: 0, endTs: 0 }, plans.filter((o) => o.address !== p.address), now);
                    return sdk.closePlan(client, new PublicKey(p.address), keep);
                  });
                  setBusy(null);
                }}
                data-testid="plan-stop"
              >
                {busy === p.address ? "Stopping" : "Stop"}
              </button>
            )}
          </div>
        );
      })}
      <TxStatus state={tx.state} successLabel="Plan stopped. No more renewals" onDismiss={tx.reset} />
    </div>
  );
}

/** Portfolio: the wallet's plans, the cover each holds now, and every renewal and payout with its transaction. */
export function PlanSection() {
  const { account, data, version } = useApp();
  const live = typeof data.backstop === "function";
  const plans = useAsync(async () => {
    if (!live || !account.address) return [];
    const [sdk, client] = await Promise.all([import("@backstop/sdk"), data.backstop!()]);
    return sdk.fetchPlans(client, new PublicKey(account.address));
  }, [data, account.address, version]);
  const activity = useAsync(
    async () => {
      const out: Record<string, PlanActivity[]> = {};
      const list = plans.data ?? [];
      if (!live || list.length === 0) return out;
      const [sdk, client] = await Promise.all([import("@backstop/sdk"), data.backstop!()]);
      for (const p of list) out[p.address] = await sdk.fetchPlanActivity(client, new PublicKey(p.address), 30);
      return out;
    },
    [data, (plans.data ?? []).map((p) => `${p.address}:${p.renewals}`).join("|")],
    { poll: false },
  );
  if (!live || !account.address) return null;
  const list = plans.data ?? [];
  return (
    <div className="card-pad" data-testid="portfolio-plans">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="t-h3">Keep me covered</h2>
        <Link href="/plan" className="text-[13.5px] text-mist underline-offset-[3px] hover:text-bone hover:underline">
          {list.length ? "New or changed plan" : "Set up daily cover"}
        </Link>
      </div>
      {list.length === 0 ? (
        <p className="text-[14.5px] text-mist">No plan yet. Set one up and Backstop buys your cover every day within a budget you choose.</p>
      ) : (
        <>
          <PlanRows plans={list} />
          {list.map((p) => {
            const rows = (activity.data?.[p.address] ?? []).filter((a) => a.kind === "renewed" || a.kind === "paid");
            if (rows.length === 0) return null;
            return (
              <div key={p.address} className="mt-4" data-testid="plan-activity">
                <div className="label mb-1">
                  {p.asset} {p.direction === "down" ? "long" : "short"} plan, renewals and payouts
                </div>
                {rows.map((a) => (
                  <div key={a.signature + a.kind} className="flex flex-wrap items-center justify-between gap-3 border-b border-seam py-2 text-[14px]">
                    <span className="text-bone">
                      {a.kind === "renewed"
                        ? `Bought ${usd(a.coverUsd ?? 0)} of cover for the day ending ${dateLabel(a.endTs ?? 0)}, paid ${usd(a.premiumUsd ?? 0)}`
                        : `Line touched: paid ${usd(a.paidUsd ?? 0)} to your wallet`}
                    </span>
                    <span className="flex items-center gap-3 text-mist">
                      <span className="t-fine">{a.time ? new Date(a.time * 1000).toISOString().slice(0, 16).replace("T", " ") + "Z" : ""}</span>
                      <ExplorerLink signature={a.signature} />
                    </span>
                  </div>
                ))}
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}
