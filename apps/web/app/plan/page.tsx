"use client";

// "Keep me covered" (HW04): set a daily cover once; the program renews it every day within the
// budget and the price cap signed here, and pays it at the touch with no click.

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PublicKey } from "@solana/web3.js";
import type { Asset, CoverQuote } from "@backstop/core";
import { useApp } from "@/components/Providers";
import { TxButton } from "@/components/TxButton";
import { ConnectPrompt, DevnetWalletNote, ErrorNote, KV, PageTitle, Skeleton, TxStatus } from "@/components/ui";
import { PlanRows } from "@/components/PlanSection";
import { messageOf, useAsync, useNow, useTx } from "@/lib/hooks";
import { pct, price, usd } from "@/lib/format";
import { dateLabel } from "@/lib/marketText";
import { approvalUsd, directionFor, endForDays, nextDayMarkets, nextExpiry, renewalsLeft, suggestTerms, toleranceFor } from "@/lib/plans";

const ASSETS: Asset[] = ["SOL", "BTC", "ETH"];

export default function PlanPage() {
  return (
    <Suspense fallback={<div className="page" />}>
      <PlanForm />
    </Suspense>
  );
}

function PlanForm() {
  const q = useSearchParams();
  const { account, data, version } = useApp();
  const now = useNow(30_000);
  const tx = useTx();
  const [asset, setAsset] = useState<Asset>((ASSETS as string[]).includes(q.get("asset") ?? "") ? (q.get("asset") as Asset) : "SOL");
  const [side, setSide] = useState<"long" | "short">(q.get("side") === "short" || q.get("side") === "up" ? "short" : "long");
  const [cover, setCover] = useState(q.get("cover") ?? "50");
  const [days, setDays] = useState("7");
  const [pick, setPick] = useState<string | null>(null);
  const [budget, setBudget] = useState<string | null>(null);
  const [quote, setQuote] = useState<CoverQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const live = typeof data.backstop === "function";
  const markets = useAsync(() => data.fetchTouchMarkets({ activeOnly: true }), [data]);
  const spots = useAsync(() => data.getSpotPrices(), [data]);
  const plans = useAsync(async () => {
    if (!live || !account.address) return [];
    const [sdk, client] = await Promise.all([import("@backstop/sdk"), data.backstop!()]);
    return sdk.fetchPlans(client, new PublicKey(account.address));
  }, [data, account.address, version]);

  const direction = directionFor(side);
  const spot = spots.data?.[asset] ?? 0;
  const options = useMemo(
    () => (spot > 0 ? nextDayMarkets(markets.data ?? [], asset, direction, spot, now) : []),
    [markets.data, asset, direction, spot, now],
  );
  // Default to the line nearest 10% from spot, the product's standard distance.
  const chosen = options.find((o) => o.m.address === pick) ?? [...options].sort((a, b) => Math.abs(a.distance - 0.1) - Math.abs(b.distance - 0.1))[0];
  const coverN = Number(cover);
  const daysN = Math.round(Number(days));
  const validCover = Number.isFinite(coverN) && coverN >= 1;
  const validDays = Number.isFinite(daysN) && daysN >= 1 && daysN <= 29;

  useEffect(() => {
    setQuote(null);
    setQuoteError(null);
    setBudget(null);
    if (!chosen || !validCover) return;
    let cancelled = false;
    const t = setTimeout(() => {
      data
        .quoteCover(chosen.m, coverN)
        .then((r) => !cancelled && setQuote(r))
        .catch((e) => !cancelled && setQuoteError(messageOf(e)));
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [data, chosen?.m.address, coverN, validCover]); // eslint-disable-line react-hooks/exhaustive-deps

  const suggested = quote ? suggestTerms(coverN, quote.premiumUsd) : null;
  const budgetN = budget === null ? (suggested?.maxPremiumUsd ?? 0) : Number(budget);
  const maxPrice = suggested ? Math.min(0.99, Math.max(suggested.maxPrice, Math.ceil((budgetN / coverN) * 10_000) / 10_000)) : 0;
  const endTs = endForDays(validDays ? daysN : 1, now);
  const existing = (plans.data ?? []).find((p) => p.asset === asset && p.direction === direction);
  const others = (plans.data ?? []).filter((p) => p !== existing);
  const total = approvalUsd({ maxPremiumUsd: budgetN, endTs }, others, now);
  const budgetOk = Number.isFinite(budgetN) && budgetN > 0 && budgetN < coverN;
  const ready = live && !!account.address && !!chosen && !!quote && validCover && validDays && budgetOk && tx.state.status !== "pending";

  async function submit() {
    if (!account.address) return account.connect();
    if (!chosen || !quote) return;
    await tx.run(async () => {
      const [sdk, client] = await Promise.all([import("@backstop/sdk"), data.backstop!()]);
      return sdk.openPlan(client, {
        asset,
        direction,
        distancePct: Math.round(chosen.distance * 10_000) / 10_000,
        tolerancePct: Math.round(toleranceFor(chosen.distance) * 10_000) / 10_000,
        coverUsd: coverN,
        maxPremiumUsd: budgetN,
        maxPrice,
        endTs,
        approveUsd: total,
      });
    });
  }

  return (
    <div className="page">
      <PageTitle
        title="Keep me covered"
        sub="Set your cover once. Every morning at 08:00 UTC Backstop buys the next day's cover for you, inside the daily budget you sign here, and pays it to your wallet the moment the line is touched. One approval, no daily clicks."
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="card-pad space-y-5" data-testid="plan-form">
          <div className="grid gap-x-4 gap-y-4 min-[640px]:grid-cols-2">
            <label className="block">
              <span className="label">Asset</span>
              <select className="input mt-1.5" value={asset} onChange={(e) => { setAsset(e.target.value as Asset); setPick(null); }} aria-label="Asset">
                {ASSETS.map((a) => (
                  <option key={a}>{a}</option>
                ))}
              </select>
            </label>
            <div>
              <span className="label">Your position</span>
              <div className="mt-1.5 flex h-11 gap-[22px] border-b border-seam" role="radiogroup" aria-label="Side">
                {(["long", "short"] as const).map((s) => (
                  <button
                    type="button"
                    key={s}
                    role="radio"
                    aria-checked={side === s}
                    onClick={() => { setSide(s); setPick(null); }}
                    className={`relative text-[14.5px] transition-colors ${side === s ? "text-bone" : "text-mist hover:text-bone"}`}
                  >
                    {s === "long" ? "Long (cover a drop)" : "Short (cover a rally)"}
                    {side === s && <span className="absolute -bottom-px left-0 right-0 h-0.5 bg-brass" aria-hidden />}
                  </button>
                ))}
              </div>
            </div>
            <label className="block">
              <span className="label">Cover per day (USDC paid on a touch)</span>
              <input className="input num mt-1.5" inputMode="decimal" value={cover} onChange={(e) => setCover(e.target.value)} aria-label="Cover per day" data-testid="plan-cover" />
            </label>
            <label className="block">
              <span className="label">For how many days</span>
              <input className="input num mt-1.5" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} aria-label="Days" data-testid="plan-days" />
            </label>
          </div>

          <div>
            <span className="label">Line, distance from {asset} spot {spot > 0 ? `(${price(spot)})` : ""}</span>
            {markets.loading && !markets.data ? (
              <Skeleton className="mt-2 h-11" />
            ) : options.length === 0 ? (
              <p className="mt-2 text-[14.5px] text-mist" data-testid="plan-no-line">
                No {asset} {direction} line for {dateLabel(nextExpiry(now))} is listed yet. The keeper lists the next day&apos;s lines every day; try again shortly.
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2" role="radiogroup" aria-label="Line">
                {options.map((o) => (
                  <button
                    key={o.m.address}
                    type="button"
                    role="radio"
                    aria-checked={chosen?.m.address === o.m.address}
                    onClick={() => setPick(o.m.address)}
                    className={`num relative pb-1 text-[14.5px] ${chosen?.m.address === o.m.address ? "text-bone" : "text-mist hover:text-bone"}`}
                  >
                    {pct(o.distance)} {direction === "down" ? "below" : "above"}
                    {chosen?.m.address === o.m.address && <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-brass" aria-hidden />}
                  </button>
                ))}
              </div>
            )}
            <p className="t-fine mt-2">Each day the plan buys the listed line closest to this distance from the price at that moment, within ±{chosen ? pct(toleranceFor(chosen.distance)) : "4%"}.</p>
          </div>

          <div>
            <label className="label" htmlFor="plan-budget">Daily budget (most it spends per day)</label>
            <input
              id="plan-budget"
              className="input num mt-1.5"
              inputMode="decimal"
              value={budget ?? (suggested ? suggested.maxPremiumUsd.toFixed(2) : "")}
              placeholder={quote ? "" : "waiting for today's price"}
              onChange={(e) => setBudget(e.target.value)}
              data-testid="plan-budget"
            />
            <p className="t-fine mt-2">
              Today&apos;s cover costs {quote ? usd(quote.premiumUsd) : "..."}. The suggested budget adds 25% for a pricier day. If a day costs more than the budget, the plan buys as much cover as the budget allows; it never pays more than {suggested ? price(maxPrice) : "the cap"} per USDC of cover.
            </p>
          </div>
          {quoteError && <ErrorNote message={quoteError} />}
          {!budgetOk && budget !== null && <ErrorNote message="The daily budget must be above 0 and below the cover." />}
        </div>

        <div className="card-pad space-y-4 self-start" data-testid="plan-summary">
          <h2 className="t-h3">Your plan</h2>
          <div>
            <KV k="Cover" v={validCover ? `${usd(coverN)} a day` : "—"} />
            <KV k="Line" v={chosen ? `${pct(chosen.distance)} ${direction === "down" ? "below" : "above"} spot` : "—"} />
            <KV k="First cover" v={`day ending ${dateLabel(nextExpiry(now))}`} />
            <KV k="Last cover" v={validDays ? `day ending ${dateLabel(endTs)}` : "—"} />
            <KV k="Daily budget" v={budgetOk ? usd(budgetN) : "—"} />
            <KV k="Most it can spend" v={budgetOk && validDays ? usd(budgetN * renewalsLeft(endTs, now)) : "—"} testId="plan-total" />
          </div>
          {!account.address ? (
            <ConnectPrompt inset message="Connect a wallet to set up your plan." />
          ) : !live ? (
            <p className="text-[14.5px] text-mist">Plans run on the live devnet site.</p>
          ) : (
            <>
              <p className="t-deal">
                One approval lets Backstop spend up to <b className="num font-normal text-bone">{usd(total)}</b> of your USDC
                {others.some((p) => p.active) ? " across your plans" : ""}, never more than the daily budget, and only on this cover. Stop any time.
              </p>
              <TxButton
                className="btn-primary btn-lg w-full"
                status={tx.state.status}
                idle={existing?.active ? "Update my plan" : "Keep me covered"}
                disabled={!ready}
                onClick={submit}
                data-testid="plan-submit"
              />
              <DevnetWalletNote />
            </>
          )}
          <TxStatus
            state={tx.state}
            successLabel="Plan set. The first cover is bought within a few minutes"
            after={<Link href="/portfolio" className="text-[13px]">See it in Portfolio</Link>}
            onDismiss={tx.reset}
          />
          {plans.error && <ErrorNote message={plans.error} />}
        </div>
      </div>

      {(plans.data ?? []).length > 0 && (
        <div className="card-pad" data-testid="plan-list">
          <h2 className="t-h3 mb-3">Your plans</h2>
          <PlanRows plans={plans.data ?? []} />
        </div>
      )}
    </div>
  );
}
