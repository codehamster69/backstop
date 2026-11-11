"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { marketName } from "@backstop/core";
import type { CoverQuote, TouchMarketView } from "@backstop/core";
import { useApp } from "@/components/Providers";
import { TxButton } from "@/components/TxButton";
import { DevnetWalletNote, ErrorNote, PageTitle, Skeleton, TxStatus } from "@/components/ui";
import { CLUSTER, DATA_MODE, explorerTxUrl } from "@/lib/config";
import { countdown, price, usd } from "@/lib/format";
import { messageOf, useAsync, useNow, useTx } from "@/lib/hooks";
import { dateLabel, marketSentence } from "@/lib/marketText";
import { INSTANT_PAYOUT } from "@/lib/instantPayout";
import { isDemoLine } from "@/lib/demoLine";

const DAY = 86_400;
/** A 10x long is liquidated about 9.5% below entry. */
const LIQ_DROP = 0.095;
const SIZES = [10, 25, 50];

interface FaucetStatus {
  open?: boolean;
  low?: boolean;
  solAmount: number;
  usdcAmount: number;
  claimsLeftToday?: number;
  you?: { ok: boolean; retryAt?: number } | null;
  error?: string;
}


function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children: React.ReactNode }) {
  return (
    <section className="card-pad flex flex-col gap-4" data-testid={`try-step-${n}`} data-done={done ? "1" : "0"}>
      <div className="flex items-center gap-3">
        <span className={`num flex h-7 w-7 items-center justify-center rounded-full border text-[13px] ${done ? "border-brass bg-brass text-ink" : "border-seam-strong text-mist"}`}>{done ? "✓" : n}</span>
        <h2 className="t-h">{title}</h2>
      </div>
      {children}
    </section>
  );
}

function wait(secs: number) {
  const m = Math.max(1, Math.ceil(secs / 60));
  return m < 90 ? `${m} minutes` : `${Math.round(m / 60)} hours`;
}

export default function TryPage() {
  const { account, data, slippageBps, version, refresh } = useApp();
  const now = useNow(5000);
  const devnet = CLUSTER === "devnet";

  // Step 1: funds
  const balance = useAsync(async () => (account.address ? data.getUsdcBalance(account.address) : null), [account.address, data, version]);
  const faucet = useAsync<FaucetStatus>(async () => {
    const res = await fetch(`/api/faucet${account.address ? `?wallet=${account.address}` : ""}`, { cache: "no-store" });
    return (await res.json()) as FaucetStatus;
  }, [account.address, version]);
  const [claim, setClaim] = useState<{ status: "idle" | "pending" | "ok" | "error"; message?: string; signature?: string }>({ status: "idle" });
  const funded = (balance.data ?? 0) >= 20 || claim.status === "ok";

  async function claimFunds() {
    if (!account.address) return account.connect();
    setClaim({ status: "pending" });
    try {
      const res = await fetch("/api/faucet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: account.address }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "The faucet said no.");
      setClaim({ status: "ok", signature: body.signature });
      refresh();
    } catch (e) {
      setClaim({ status: "error", message: messageOf(e) });
    }
  }

  // Step 2: pick a line
  const markets = useAsync(() => data.fetchTouchMarkets({ activeOnly: true }), [data, version]);
  const spot = useAsync(async () => (await data.getSpotPrices()).SOL, [data]);
  const live = useMemo(() => (markets.data ?? []).filter((m) => !m.touched && !m.resolved && m.liquidityUsd >= 5 && m.endTs - now > 360), [markets.data, now]);
  const demo = live.filter((m) => isDemoLine(m) && m.endTs - now > 15 * 60).sort((a, b) => b.endTs - a.endTs)[0];
  const liq = spot.data ? spot.data * (1 - LIQ_DROP) : null;
  const daily = useMemo(() => {
    if (!liq) return undefined;
    const downs = live.filter((m) => m.asset === "SOL" && m.direction === "down" && !isDemoLine(m));
    const soonest = Math.min(...downs.map((m) => m.endTs));
    const day = downs.filter((m) => m.endTs === soonest);
    const above = day.filter((m) => m.barrier >= liq).sort((a, b) => a.barrier - b.barrier)[0];
    return above ?? day.sort((a, b) => b.barrier - a.barrier)[0];
  }, [live, liq]);
  const [pick, setPick] = useState<"demo" | "daily">("daily");
  useEffect(() => {
    if (demo) setPick("demo");
  }, [demo?.address]); // eslint-disable-line react-hooks/exhaustive-deps
  const market = pick === "demo" ? demo : daily;
  const [size, setSize] = useState(25);
  // Sizes the line can actually fill: the demo line is seeded small, so offer what fits instead of an error.
  const fill = useAsync(async () => (market ? data.maxCover(market, 50) : 0), [data, market?.address]); // eslint-disable-line react-hooks/exhaustive-deps
  const sizes = useMemo(() => {
    const max = fill.data ?? 50;
    const fits = SIZES.filter((x) => x <= max);
    return fits.length ? fits : max >= 1 ? [Math.floor(max)] : [];
  }, [fill.data]);
  useEffect(() => {
    if (sizes.length && !sizes.includes(size)) setSize(sizes[sizes.length - 1]!);
  }, [sizes]); // eslint-disable-line react-hooks/exhaustive-deps

  // Step 3: buy
  const [quote, setQuote] = useState<CoverQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const tx = useTx();
  useEffect(() => {
    setQuote(null);
    setQuoteError(null);
    if (!market || !sizes.includes(size)) return;
    let cancelled = false;
    data
      .quoteCover(market, size)
      .then((q) => !cancelled && setQuote(q))
      .catch((e) => !cancelled && setQuoteError(messageOf(e)));
    return () => {
      cancelled = true;
    };
  }, [data, market?.address, size, sizes]); // eslint-disable-line react-hooks/exhaustive-deps

  const bought = tx.state.status === "success";
  const shareText = "I just bought liquidation cover on Backstop with test money in under two minutes. Wicked out? Paid out.";
  const [copied, setCopied] = useState(false);
  const shareUrl = typeof window === "undefined" ? "" : `${window.location.origin}/try`;

  if (!devnet || DATA_MODE !== "live") {
    return (
      <div className="page">
        <PageTitle title="Try Backstop" sub="The test-money trial runs on devnet. This site is not on devnet, so there is no faucet here." />
      </div>
    );
  }

  const low = faucet.data?.low || faucet.data?.open === false;
  const mine = faucet.data?.you;

  return (
    <div className="page" data-testid="try-page">
      <PageTitle
        title="Try it in two minutes"
        sub="Free test money, one sample position, one real cover bought on Solana devnet. Nothing here has real value."
      />

      <div className="mt-8 flex max-w-[760px] flex-col gap-5">
        <Step n={1} title="Get test funds" done={funded}>
          <p className="text-mist">
            One press sends {faucet.data?.solAmount ?? 0.02} devnet SOL for network fees and {faucet.data?.usdcAmount ?? 200} test USDC to your wallet. Once per wallet every 24 hours.
          </p>
          {!account.address ? (
            <button className="btn-primary self-start" onClick={account.connect} data-testid="try-connect">
              Connect wallet
            </button>
          ) : funded ? (
            <p data-testid="try-funded" className="text-bone">
              {claim.status === "ok" ? (
                <>
                  Sent {faucet.data?.usdcAmount ?? 200} test USDC and {faucet.data?.solAmount ?? 0.02} SOL.
                </>
              ) : (
                <>
                  You already have test USDC. Balance: <b className="num font-normal">{usd(balance.data ?? 0)}</b> mUSDC.
                </>
              )}
              {claim.signature && (
                <>
                  {" "}
                  <a className="underline underline-offset-[3px]" href={explorerTxUrl(claim.signature)} target="_blank" rel="noreferrer">
                    View transaction
                  </a>
                </>
              )}
            </p>
          ) : (
            <div className="flex flex-col items-start gap-3">
              <button className="btn-primary" onClick={claimFunds} disabled={claim.status === "pending" || !!low || (mine != null && !mine.ok)} data-testid="try-claim">
                {claim.status === "pending" ? "Sending" : "Get test funds"}
              </button>
              {low && <ErrorNote message="Trial funds are being refilled, try again shortly. In the meantime, the Get test USDC link at the top and faucet.solana.com (devnet SOL) also work." />}
              {mine && !mine.ok && mine.retryAt && <p className="text-mist">This wallet already claimed. You can claim again in {wait(mine.retryAt - now)}. Use the Get test USDC link at the top for more.</p>}
              {claim.status === "error" && <ErrorNote message={claim.message ?? "The faucet could not send."} />}
            </div>
          )}
          <DevnetWalletNote />
        </Step>

        <Step n={2} title="Pick a position to protect" done={!!market && funded}>
          {markets.loading || spot.loading ? (
            <Skeleton className="h-24 w-full" />
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  data-testid="try-pick-daily"
                  aria-pressed={pick === "daily"}
                  onClick={() => setPick("daily")}
                  className={`rounded-paper border p-4 text-left ${pick === "daily" ? "border-brass" : "border-seam-strong"}`}
                >
                  <div className="t-label">Sample position</div>
                  <div className="mt-1 text-bone">10x SOL long at {spot.data ? price(spot.data) : "spot"}</div>
                  <div className="t-fine mt-1">
                    Liquidated near {liq ? price(liq) : "-"}. {daily ? `Cover line: ${marketSentence(daily)} before ${dateLabel(daily.endTs)}.` : "No daily line is listed right now."}
                  </div>
                </button>
                <button
                  type="button"
                  data-testid="try-pick-demo"
                  aria-pressed={pick === "demo"}
                  disabled={!demo}
                  onClick={() => setPick("demo")}
                  className={`rounded-paper border p-4 text-left disabled:opacity-50 ${pick === "demo" ? "border-brass" : "border-seam-strong"}`}
                >
                  <div className="t-label">Demo line · watch it touch</div>
                  <div className="mt-1 text-bone">{demo ? marketSentence(demo) : "Demo line is being listed"}</div>
                  <div className="t-fine mt-1">
                    {demo ? `Just beyond spot, ends in ${countdown(demo.endTs, now)}. Most likely to touch while you watch.` : "A new short line is listed every couple of hours by the keeper."}
                  </div>
                </button>
              </div>
              <p className="t-fine">
                Have a real Jupiter Perps position? Paste your wallet on the{" "}
                <Link className="underline underline-offset-[3px]" href="/">
                  Protect page
                </Link>{" "}
                to cover it instead.
              </p>
            </>
          )}
        </Step>

        <Step n={3} title="Buy the cover" done={bought}>
          {!market ? (
            <p className="text-mist">No line to buy yet.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Cover size">
                <span className="t-label mr-1">Pays if touched</span>
                {sizes.map((s) => (
                  <button key={s} type="button" aria-pressed={size === s} onClick={() => setSize(s)} className={`num rounded-full border px-3 py-1 text-[13.5px] ${size === s ? "border-brass text-bone" : "border-seam-strong text-mist"}`}>
                    {usd(s, 0)}
                  </button>
                ))}
              </div>
              <div className="text-mist" data-testid="try-quote">
                {quoteError ? (
                  <ErrorNote message={quoteError} />
                ) : quote ? (
                  <>
                    Pay <b className="num font-normal text-bone">{usd(quote.premiumUsd)}</b> now. If SOL touches {price(market.barrier)} before {dateLabel(market.endTs)} you get{" "}
                    <b className="num font-normal text-bone">{usd(quote.tokens)}</b>. If not, the premium is gone.
                  </>
                ) : (
                  "Getting a price..."
                )}
              </div>
              <div className="flex flex-col items-start gap-3">
                <TxButton
                  status={tx.state.status}
                  idle={account.address ? "Buy cover" : "Connect wallet"}
                  data-testid="try-buy"
                  disabled={tx.state.status === "pending" || (!!account.address && (!quote || !funded))}
                  onClick={() => (account.address ? quote && tx.run(() => data.buyCover(quote, slippageBps, { autoPayout: true })) : account.connect())}
                />
                <TxStatus state={tx.state} successLabel="Cover bought" onDismiss={tx.reset} />
              </div>
            </>
          )}
        </Step>

        {bought && (
          <section className="card-pad flex flex-col gap-4" data-testid="try-next">
            <h2 className="t-h">What happens next</h2>
            <ul className="flex list-disc flex-col gap-2 pl-5 text-mist">
              <li>
                See it in{" "}
                <Link className="text-bone underline underline-offset-[3px]" href="/portfolio">
                  Portfolio
                </Link>
                .
              </li>
              <li>
                {INSTANT_PAYOUT
                  ? "If SOL touches the line, the keeper pays your wallet automatically within a minute. No click needed."
                  : "If SOL touches the line, your cover pays at expiry and you claim it in Portfolio."}{" "}
                Watch the keeper on{" "}
                <Link className="text-bone underline underline-offset-[3px]" href="/status">
                  Status
                </Link>
                .
              </li>
              <li>Selling early is always possible from the same cover in Portfolio.</li>
            </ul>
            <div className="flex flex-wrap gap-3">
              <Link href="/portfolio" className="btn-primary">
                Open Portfolio
              </Link>
              <a className="btn-ghost" target="_blank" rel="noreferrer" href={`https://x.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`}>
                Share on X
              </a>
              <button
                className="btn-ghost"
                onClick={() => {
                  navigator.clipboard?.writeText(shareUrl).then(() => setCopied(true)).catch(() => undefined);
                }}
              >
                {copied ? "Link copied" : "Copy link"}
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
