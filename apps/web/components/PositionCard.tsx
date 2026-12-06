"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { coverTokens, marketName, selectCoverMarket, type CoverQuote, type PerpPosition, type TouchMarketView } from "@backstop/core";
import { liqDistance, missingBarrierMessage } from "@/lib/cover";
import { countdown, distanceFrac, pct, price, usd } from "@/lib/format";
import { messageOf, useNow, useTx } from "@/lib/hooks";
import { CoverSlip } from "./brand/CoverSlip";
import { RollingNumber } from "./brand/RollingNumber";
import { Tick } from "./motion";
import { useTickClass } from "./feedback";
import { AutoPayoutOption, PAYOUT_FOOTNOTE } from "./AutoPayout";
import { INSTANT_PAYOUT } from "@/lib/instantPayout";
import { TxButton } from "./TxButton";
import { CopyLink } from "./ShareCoverLink";
import { useApp } from "./Providers";
import { AssetIcon, ErrorNote, ExplorerLink, SlippageControl, Spinner, TxStatus, DevnetWalletNote } from "./ui";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 1794412800 -> "Nov 18, 08:00 UTC" */
function coverDate(ts: number): string {
  const d = new Date(ts * 1000);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${hh}:${mm} UTC`;
}

type Mark = { key: "mark" | "liq" | "cover"; p: number; label: string; fill: string; side: "above" | "below" };

function PriceRail({ pos, spot, barrier, coveragePct }: { pos: PerpPosition; spot: number; barrier: number | null; coveragePct: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(480);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    setW(el.clientWidth || 480);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setW(el.clientWidth || 480));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const dotTick = useTickClass(spot);
  const pts = [pos.liqPrice, spot, pos.entryPrice, ...(barrier ? [barrier] : [])];
  const lo = Math.min(...pts);
  const hi = Math.max(...pts);
  const pad = (hi - lo) * 0.12 || 1;
  const frac = (p: number) => (p - (lo - pad)) / (hi - lo + pad * 2);
  const px = (p: number) => frac(p) * w;
  const pctX = (p: number) => `${(frac(p) * 100).toFixed(2)}%`;

  // Label placement: cover and mark default above, liquidation below; flip any label that would sit within 70px of another on the same side.
  const marks: Mark[] = [];
  if (barrier) marks.push({ key: "cover", p: barrier, label: `Cover line ${price(barrier)}`, fill: "#ffd485", side: "above" });
  marks.push({ key: "mark", p: spot, label: `Mark ${price(spot)}`, fill: "#efe9dc", side: "above" });
  marks.push({ key: "liq", p: pos.liqPrice, label: `Liq ${price(pos.liqPrice)}`, fill: "#ff5c4a", side: "below" });
  const placed: Mark[] = [];
  for (const m of marks) {
    const clash = (side: Mark["side"]) => placed.some((o) => o.side === side && Math.abs(px(o.p) - px(m.p)) < 70);
    if (clash(m.side) && !clash(m.side === "above" ? "below" : "above")) m.side = m.side === "above" ? "below" : "above";
    placed.push(m);
  }

  const half = 54; // keeps long labels inside the rail
  const anchorX = (p: number) => Math.min(Math.max(px(p), half), Math.max(w - half, half));

  const mid = 42;
  const barW = 2 + coveragePct / 25;
  const zoneToLeft = barrier != null && pos.liqPrice < barrier;
  const zone =
    barrier == null
      ? null
      : zoneToLeft
        ? { x: "0%", width: pctX(barrier) }
        : { x: pctX(barrier), width: `${(100 - frac(barrier) * 100).toFixed(2)}%` };

  return (
    <div ref={box} className="relative h-[84px]" aria-hidden data-testid="price-rail">
      <svg className="block h-full w-full overflow-visible" fontFamily='"Geist Variable", Geist, sans-serif' fontSize="12">
        <defs>
          <pattern id={`hatch-${uid}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="6" stroke="#e8b04a" strokeWidth="1.2" opacity=".5" />
          </pattern>
        </defs>
        <line x1="0" x2="100%" y1={mid} y2={mid} stroke="#2d525c" strokeWidth="1" />
        <rect
          className={`rail-draw ${spot <= pos.liqPrice ? "rail-draw-from-right" : "rail-draw-from-left"}`}
          x={pctX(Math.min(spot, pos.liqPrice))}
          width={`${(Math.abs(frac(spot) - frac(pos.liqPrice)) * 100).toFixed(2)}%`}
          y={mid - 0.75}
          height="1.5"
          fill="#efe9dc"
          opacity=".55"
        />
        {zone && <rect x={zone.x} width={zone.width} y={mid - 9} height="18" fill={`url(#hatch-${uid})`} />}
        <line className="rail-liq" x1={pctX(pos.liqPrice)} x2={pctX(pos.liqPrice)} y1={mid - 16} y2={mid + 16} stroke="#ff5c4a" strokeWidth="1.5" strokeDasharray="2 3" />
        {barrier != null && (
          <line
            className="rail-drop"
            x1={pctX(barrier)}
            x2={pctX(barrier)}
            y1={mid - 24}
            y2={mid + 24}
            stroke="#e8b04a"
            strokeWidth={barW}
            style={{ transition: "stroke-width 200ms var(--ease-out)" }}
            data-testid="cover-bar"
          />
        )}
        <circle className={dotTick} cx={pctX(spot)} cy={mid} r="5.5" fill="currentColor" style={{ color: "#efe9dc" }} />
        {marks.map((m) => (
          <text key={m.key} x={anchorX(m.p)} y={m.side === "above" ? (m.key === "cover" ? mid - 30 : mid - 16) : mid + 36} fill={m.fill} textAnchor="middle">
            {m.label}
          </text>
        ))}
      </svg>
    </div>
  );
}

const MIN_LEAD_SECS = 6 * 3600;

type Snap = { tokens: number; premium: number; barrier: number; endTs: number; asset: string; insured: string };

export function PositionCard({
  pos,
  markets,
  spot,
  onRemove,
  wallet,
}: {
  pos: PerpPosition;
  markets: TouchMarketView[];
  spot: number;
  onRemove?: () => void;
  /** Owner of a Jupiter position; shows a "Share cover-my-perp link" (the Blink at /perp/<wallet>). */
  wallet?: string;
}) {
  const { account, data, slippageBps } = useApp();
  const now = useNow(1000);
  const [coveragePct, setCoveragePct] = useState(50);
  const [autoPayout, setAutoPayout] = useState(true);
  const [quote, setQuote] = useState<CoverQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [snap, setSnap] = useState<Snap | null>(null);
  const tx = useTx();

  // Lines about to expire are not worth selling cover on (a few hours of protection, thin pools), so prefer lines with at least MIN_LEAD left.
  const market = useMemo(() => {
    const roomy = markets.filter((m) => m.endTs - now >= MIN_LEAD_SECS);
    return selectCoverMarket(pos, roomy, now) ?? selectCoverMarket(pos, markets, now);
  }, [pos, markets, Math.floor(now / 60)]); // eslint-disable-line react-hooks/exhaustive-deps
  const tokens = useMemo(() => coverTokens(pos, coveragePct / 100), [pos, coveragePct]);
  const marketAddr = market?.address;
  // Most cover the chosen line can fill right now (null until known). Caps the slider so a visitor can only ask for what exists.
  const [maxFill, setMaxFill] = useState<number | null>(null);
  useEffect(() => {
    setMaxFill(null);
    if (!market) return;
    let cancelled = false;
    data
      .maxCover(market, pos.collateralUsd)
      .then((n) => !cancelled && setMaxFill(n))
      .catch(() => !cancelled && setMaxFill(null));
    return () => {
      cancelled = true;
    };
  }, [data, marketAddr, pos.collateralUsd]); // eslint-disable-line react-hooks/exhaustive-deps
  const capPct = maxFill == null ? 100 : Math.min(100, Math.floor(((maxFill / pos.collateralUsd) * 100) / 5) * 5);
  const soldOut = maxFill != null && capPct < 25;
  useEffect(() => {
    if (!soldOut && coveragePct > capPct) setCoveragePct(Math.max(25, capPct));
  }, [capPct, soldOut, coveragePct]);

  // A new market invalidates the old quote; a new amount keeps it on screen (so the numbers roll) until the next one arrives.
  useEffect(() => {
    setQuote(null);
  }, [marketAddr]);

  useEffect(() => {
    setQuoteError(null);
    if (!market || !(tokens > 0) || soldOut || tokens > (maxFill ?? Infinity)) return;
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
  }, [data, market, tokens, soldOut, maxFill]);

  const fresh = quote != null && quote.tokens === tokens;
  const dist = liqDistance(pos, spot);
  const barrierGap = market ? Math.abs(distanceFrac(market.barrier, pos.liqPrice)) : 0;
  const sideLabel = `${pos.side === "long" ? "Long" : "Short"} ${Math.round(pos.leverage * 10) / 10}x`;
  const sliderId = `cov-${pos.entryPrice}-${pos.liqPrice}`;

  async function protect() {
    if (!account.address) {
      account.connect();
      return;
    }
    if (!quote || !fresh || !market) return;
    setSnap({
      tokens: quote.tokens,
      premium: quote.premiumUsd,
      barrier: market.barrier,
      endTs: market.endTs,
      asset: pos.asset,
      insured: `${pos.asset}-PERP, ${sideLabel.toLowerCase()}`,
    });
    await tx.run(() => data.buyCover(quote, slippageBps, { autoPayout }));
  }

  return (
    <article className="grid overflow-hidden rounded-panel border border-seam bg-hull min-[900px]:grid-cols-[minmax(0,11fr)_minmax(0,9fr)]" data-testid="position-card">
      {/* position */}
      <div className="min-w-0 px-[18px] py-5 sm:px-7 sm:py-[26px]">
        <div className="flex items-center gap-3">
          <AssetIcon asset={pos.asset} size={36} />
          <div className="min-w-0">
            <h3 className="text-lg font-semibold tracking-[-0.01em]">{pos.asset}-PERP</h3>
            <p className="text-[13px] text-mist">{pos.venue === "jupiter" ? "Jupiter Perps" : "Entered manually"}</p>
          </div>
          <span className="chip">{sideLabel}</span>
          {onRemove && (
            <button className="ml-auto text-[13px] text-mist underline decoration-seam2 underline-offset-4 hover:text-bone" onClick={onRemove} aria-label="Remove position">
              Remove
            </button>
          )}
        </div>

        <div className="num my-[26px] grid grid-cols-2 gap-x-6 gap-y-[18px] min-[420px]:grid-cols-3">
          {[
            ["Size", usd(pos.sizeUsd, 0), undefined, undefined],
            ["Collateral", usd(pos.collateralUsd, 0), undefined, undefined],
            ["Entry", price(pos.entryPrice), undefined, undefined],
            ["Mark", <Tick key="m" value={price(spot)} />, undefined, undefined],
            ["Liquidation", price(pos.liqPrice), "text-flare", "liq-price"],
            ["Distance to liquidation", dist <= 0 ? "Past it" : pct(dist), dist < 0.05 ? "text-flare" : "text-bone", "liq-distance"],
          ].map(([k, v, tone, id]) => (
            <div key={k as string}>
              <span className="block text-[13px] text-mist">{k}</span>
              <b className={`text-[17px] font-medium ${tone ?? ""}`} data-testid={id}>
                {v}
              </b>
            </div>
          ))}
        </div>

        {pos.venue === "jupiter" && wallet && (
          <div className="-mt-2 mb-4">
            <CopyLink path={`/perp/${wallet}`} label="Share cover-my-perp link" />
          </div>
        )}

        <PriceRail pos={pos} spot={spot} barrier={market?.barrier ?? null} coveragePct={coveragePct} />
        {dist <= 0 && (
          <div className="mt-3">
            <ErrorNote message={`At the current mark of ${price(spot)}, this position is already at or past its liquidation price of ${price(pos.liqPrice)}. Check the entry and liquidation prices you entered.`} />
          </div>
        )}
        {market && (
          <p className="t-fine mt-1.5">
            Your cover line sits {pct(barrierGap)} before your liquidation price, so the cover is already paid when the position goes.
          </p>
        )}
      </div>

      {/* cover */}
      <div
        className="relative min-w-0 border-t border-seam px-[18px] py-5 sm:px-7 sm:py-[26px] min-[900px]:border-l min-[900px]:border-t-0"
        style={{ background: "color-mix(in srgb, var(--hull-2) 45%, var(--hull))" }}
      >
        {!market ? (
          <div data-testid="no-market" className="flex h-full flex-col justify-center gap-2">
            <h4 className="t-h3">No cover line fits this position yet</h4>
            <p className="text-sm text-mist">{missingBarrierMessage(pos, markets, spot, now)}</p>
          </div>
        ) : soldOut ? (
          <div data-testid="sold-out" className="flex h-full flex-col justify-center gap-2">
            <h4 className="t-h3">This cover line is nearly sold out</h4>
            <p className="text-sm text-mist">
              It can fill about {usd(maxFill ?? 0)} of cover right now, less than the smallest amount we sell for this position. More is listed at the next listing, 08:00 UTC.
            </p>
          </div>
        ) : (
          <div className="flex flex-col">
            <p className="t-deal mb-[22px]" data-testid="deal-sentence">
              {quote ? (
                <>
                  Pay{" "}
                  <b className="num font-normal text-bone">
                    <RollingNumber value={quote.premiumUsd} format={usd} />
                  </b>{" "}
                  now.{" "}
                </>
              ) : null}
              Get{" "}
              <b className="num font-normal text-brass">
                <RollingNumber value={tokens} format={usd} />
              </b>{" "}
              if {pos.asset} touches {price(market.barrier)} before {coverDate(market.endTs)}.
            </p>

            <div className="flex items-baseline justify-between gap-3 text-[13.5px] text-mist">
              <label htmlFor={sliderId}>Collateral covered</label>
              <output className="num text-bone" data-testid="coverage-label" htmlFor={sliderId}>
                {coveragePct}% of collateral, <RollingNumber value={tokens} format={usd} />
              </output>
            </div>
            <input
              id={sliderId}
              data-testid="coverage-slider"
              type="range"
              min={25}
              max={capPct}
              step={5}
              value={coveragePct}
              style={{ "--fill": `${capPct > 25 ? ((coveragePct - 25) / (capPct - 25)) * 100 : 100}%` } as CSSProperties}
              onChange={(e) => {
                setCoveragePct(Number(e.target.value));
                setSnap(null);
                tx.reset();
              }}
            />
            <div className="num flex justify-between text-xs text-fog">
              <span>25%</span>
              <span>{capPct}%</span>
            </div>
            {capPct < 100 && (
              <p className="t-fine mt-1.5" data-testid="fill-cap">
                This cover line can fill up to {usd(maxFill ?? 0)} right now, so the slider stops at {capPct}% of collateral.
              </p>
            )}

            <div className="num my-[18px] border-t border-seam">
              <div className="kv">
                <span>Premium</span>
                <b data-testid="premium">{quote ? <RollingNumber value={quote.premiumUsd} format={usd} /> : <Spinner />}</b>
              </div>
              <div className="kv">
                <span>Share of collateral</span>
                <b data-testid="premium-pct">{quote ? <RollingNumber value={quote.premiumUsd / pos.collateralUsd} format={(n) => pct(n)} /> : "–"}</b>
              </div>
              <div className="kv">
                <span>{INSTANT_PAYOUT ? "Payout if touched" : "Payout at expiry if touched"}</span>
                <b className="pay" data-testid="payout">
                  <RollingNumber value={tokens} format={usd} />
                </b>
              </div>
              <div className="kv">
                <span>Expires</span>
                <b data-testid="expiry" className="text-right">
                  {coverDate(market.endTs)}, in {countdown(market.endTs, now)}
                </b>
              </div>
            </div>

            <details className="more mb-[18px] text-[13.5px] text-mist" style={{ marginTop: -6 }}>
              <summary className="w-fit cursor-pointer list-none py-1.5 underline decoration-seam2 underline-offset-4 [&::-webkit-details-marker]:hidden">
                Market details
              </summary>
              <div className="num mt-1.5 space-y-0">
                <div className="kv border-t">
                  <span>Market</span>
                  <Link href={`/markets/${market.address}`} className="t-mono break-all text-right text-fog hover:text-bone" data-testid="selected-market">
                    {marketName(market.asset, market.direction, market.barrier, market.endTs)}
                  </Link>
                </div>
                <div className="kv">
                  <span>Implied touch probability</span>
                  <b>{pct(market.yesPrice, 0)}</b>
                </div>
                {quote && quote.priceImpact > 0.01 && (
                  <div className="kv">
                    <span>Price impact</span>
                    <b className="text-brasshi">{pct(quote.priceImpact)}</b>
                  </div>
                )}
                <div className="pt-3">
                  <SlippageControl />
                </div>
              </div>
            </details>

            {quoteError && (
              <div className="mb-3">
                <ErrorNote message={quoteError} />
              </div>
            )}

            <TxButton
              className="btn-primary btn-lg"
              status={tx.state.status}
              idle={account.address ? "Protect position" : "Connect wallet to protect"}
              disabled={!fresh || tx.state.status === "pending"}
              onClick={protect}
              data-testid="protect-button"
            />

            <div className="mt-4 empty:hidden">
              {tx.state.status === "success" && snap ? (
                <CoverSlip
                  data-testid="tx-success"
                  title="Position protected"
                  slipNo={tx.state.signature.slice(0, 8)}
                  stamp="Covered"
                  rows={[
                    { label: "Insured", value: snap.insured },
                    { label: "Pays", value: usd(snap.tokens) },
                    { label: "If", value: `${snap.asset} touches ${price(snap.barrier)} on Pyth` },
                    { label: "Before", value: coverDate(snap.endTs) },
                    { label: "Premium paid", value: usd(snap.premium) },
                  ]}
                >
                  <ExplorerLink signature={tx.state.signature} />
                  <Link href="/portfolio" className="underline underline-offset-[3px]">
                    Open portfolio
                  </Link>
                  <Link
                    href={`/plan?asset=${pos.asset}&side=${pos.side}&cover=${Math.round(snap.tokens * 100) / 100}`}
                    className="underline underline-offset-[3px]"
                    data-testid="plan-entry"
                  >
                    Keep me covered every day
                  </Link>
                </CoverSlip>
              ) : (
                <TxStatus state={tx.state} successLabel="Position protected" onDismiss={tx.reset} />
              )}
            </div>

            <AutoPayoutOption checked={autoPayout} onChange={setAutoPayout} />
            <DevnetWalletNote className="mt-3" />
            <p className="t-fine mt-3">{PAYOUT_FOOTNOTE}</p>
          </div>
        )}
      </div>
    </article>
  );
}
