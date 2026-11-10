"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { coverTokens, marketName, selectCoverMarket, type CoverQuote, type PerpPosition, type TouchMarketView } from "@backstop/core";
import { liqDistance, missingBarrierMessage } from "@/lib/cover";
import { countdown, dateTime, distanceFrac, pct, price, usd } from "@/lib/format";
import { messageOf, useNow, useTx } from "@/lib/hooks";
import { useApp } from "./Providers";
import { AssetIcon, ErrorNote, KV, SlippageControl, Spinner, TxStatus } from "./ui";

function PriceRail({ pos, spot, barrier }: { pos: PerpPosition; spot: number; barrier: number | null }) {
  const pts = [pos.liqPrice, spot, pos.entryPrice, ...(barrier ? [barrier] : [])];
  const lo = Math.min(...pts);
  const hi = Math.max(...pts);
  const pad = (hi - lo) * 0.12 || 1;
  const x = (p: number) => `${(((p - (lo - pad)) / (hi - lo + pad * 2)) * 100).toFixed(2)}%`;
  const markers: { p: number; label: string; color: string; top: boolean }[] = [
    { p: pos.liqPrice, label: "Liq", color: "#ff5c6c", top: false },
    { p: spot, label: "Spot", color: "#e7ecf3", top: true },
  ];
  if (barrier) markers.push({ p: barrier, label: "Cover", color: "#3ddc97", top: true });
  return (
    <div className="relative mt-1 h-14" aria-hidden>
      <div className="absolute left-0 right-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-line" />
      <div
        className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-gradient-to-r from-coral/60 to-mint/50"
        style={{
          left: x(Math.min(pos.liqPrice, spot)),
          width: `calc(${x(Math.max(pos.liqPrice, spot))} - ${x(Math.min(pos.liqPrice, spot))})`,
        }}
      />
      {markers.map((m) => (
        <div key={m.label} className="absolute top-1/2 -translate-x-1/2" style={{ left: x(m.p) }}>
          <div className="h-3 w-3 -translate-y-1/2 rounded-full border-2 border-bg" style={{ background: m.color }} />
          <div
            className={`absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] ${m.top ? "-top-7" : "top-3"}`}
            style={{ color: m.color }}
          >
            {m.label} <span className="num">{price(m.p)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

export function PositionCard({
  pos,
  markets,
  spot,
  onRemove,
}: {
  pos: PerpPosition;
  markets: TouchMarketView[];
  spot: number;
  onRemove?: () => void;
}) {
  const { account, data, slippageBps } = useApp();
  const now = useNow(1000);
  const [coveragePct, setCoveragePct] = useState(50);
  const [quote, setQuote] = useState<CoverQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const tx = useTx();

  const market = useMemo(() => selectCoverMarket(pos, markets, now), [pos, markets, Math.floor(now / 60)]); // eslint-disable-line react-hooks/exhaustive-deps
  const tokens = useMemo(() => coverTokens(pos, coveragePct / 100), [pos, coveragePct]);

  useEffect(() => {
    setQuote(null);
    setQuoteError(null);
    if (!market || !(tokens > 0)) return;
    let cancelled = false;
    const t = setTimeout(() => {
      data
        .quoteCover(market, tokens)
        .then((q) => !cancelled && setQuote(q))
        .catch((e) => !cancelled && setQuoteError(messageOf(e)));
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [data, market, tokens]);

  const dist = liqDistance(pos, spot);
  const distTone = dist < 0.05 ? "text-coral" : dist < 0.15 ? "text-amber" : "text-mint";
  const barrierGap = market ? Math.abs(distanceFrac(market.barrier, pos.liqPrice)) : 0;

  async function protect() {
    if (!account.address) {
      account.connect();
      return;
    }
    if (!quote) return;
    await tx.run(() => data.buyCover(quote, slippageBps));
  }

  return (
    <article className="card overflow-hidden" data-testid="position-card">
      <div className="grid gap-0 lg:grid-cols-[1.1fr_1fr]">
        {/* position */}
        <div className="p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <AssetIcon asset={pos.asset} />
              <div>
                <div className="flex items-center gap-2 font-semibold">
                  {pos.asset}-PERP
                  <span className={`chip ${pos.side === "long" ? "border-mint/40 text-mint" : "border-coral/40 text-coral"}`}>
                    {pos.side} {pos.leverage}x
                  </span>
                </div>
                <div className="text-xs text-dim">{pos.venue === "jupiter" ? "Jupiter Perps" : "Entered manually"}</div>
              </div>
            </div>
            {onRemove && (
              <button className="text-xs text-dim hover:text-coral" onClick={onRemove} aria-label="Remove position">
                Remove
              </button>
            )}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-x-6 sm:grid-cols-3">
            <KV k="Size" v={usd(pos.sizeUsd, 0)} />
            <KV k="Collateral" v={usd(pos.collateralUsd, 0)} />
            <KV k="Entry" v={price(pos.entryPrice)} />
            <KV k="Mark" v={price(spot)} />
            <KV k="Liquidation" v={<span className="text-coral">{price(pos.liqPrice)}</span>} testId="liq-price" />
            <KV k="Distance" v={<span className={distTone}>{pct(dist)}</span>} testId="liq-distance" hint="How far spot must move to liquidate you" />
          </div>
          <div className="px-3 pb-2 pt-8">
            <PriceRail pos={pos} spot={spot} barrier={market?.barrier ?? null} />
          </div>
        </div>

        {/* cover */}
        <div className="border-t border-line bg-raised/40 p-5 lg:border-l lg:border-t-0">
          {!market ? (
            <div data-testid="no-market" className="flex h-full flex-col justify-center gap-2">
              <div className="label text-amber">No cover available</div>
              <p className="text-sm text-dim">{missingBarrierMessage(pos, markets, spot, now)}</p>
            </div>
          ) : (
            <div className="flex h-full flex-col gap-3">
              <div>
                <div className="label">Cover market</div>
                <Link href={`/markets/${market.address}`} className="num mt-1 block text-sm text-sky hover:underline" data-testid="selected-market">
                  {marketName(market.asset, market.direction, market.barrier, market.endTs)}
                </Link>
                <div className="mt-0.5 text-xs text-dim">
                  Triggers {pct(barrierGap)} before your liquidation price
                </div>
              </div>

              <div>
                <div className="flex items-baseline justify-between">
                  <label htmlFor={`cov-${pos.entryPrice}-${pos.liqPrice}`} className="label">
                    Coverage
                  </label>
                  <span className="num text-sm" data-testid="coverage-label">
                    {coveragePct}% of collateral · {usd(tokens)}
                  </span>
                </div>
                <input
                  id={`cov-${pos.entryPrice}-${pos.liqPrice}`}
                  data-testid="coverage-slider"
                  type="range"
                  min={25}
                  max={100}
                  step={5}
                  value={coveragePct}
                  onChange={(e) => {
                    setCoveragePct(Number(e.target.value));
                    tx.reset();
                  }}
                  className="mt-2"
                />
                <div className="mt-1 flex justify-between text-[10px] text-faint">
                  <span>25%</span>
                  <span>100%</span>
                </div>
              </div>

              <div className="divide-y divide-line/60 rounded-lg border border-line bg-panel px-3">
                <KV k="Premium" v={quote ? usd(quote.premiumUsd) : <Spinner className="inline h-3 w-3" />} testId="premium" />
                <KV k="Premium % of collateral" v={quote ? pct(quote.premiumUsd / pos.collateralUsd) : "–"} testId="premium-pct" />
                <KV k="Payout if touched" v={<span className="text-mint">{usd(tokens)}</span>} testId="payout" />
                <KV k="Implied touch probability" v={pct(market.yesPrice, 0)} hint="YES price in the pm-AMM pool" />
                <KV k="Expires" v={`${dateTime(market.endTs)} · ${countdown(market.endTs, now)}`} testId="expiry" />
                {quote && quote.priceImpact > 0.01 && <KV k="Price impact" v={<span className="text-amber">{pct(quote.priceImpact)}</span>} />}
              </div>

              {quoteError && <ErrorNote message={quoteError} />}
              <SlippageControl />
              <button className="btn-primary w-full" disabled={!quote || tx.state.status === "pending"} onClick={protect} data-testid="protect-button">
                {tx.state.status === "pending" ? <Spinner /> : null}
                {account.address ? "Protect position" : "Connect wallet to protect"}
              </button>
              <TxStatus
                state={tx.state}
                successLabel="Position protected"
                after={
                  <Link href="/portfolio" className="underline underline-offset-2">
                    View in Portfolio →
                  </Link>
                }
                onDismiss={tx.reset}
              />
              <p className="text-[11px] leading-relaxed text-faint">
                Pays {usd(tokens)} at expiry if {pos.asset} touches {price(market.barrier)} on Pyth. The cover token trades, so you can sell it earlier.
              </p>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
