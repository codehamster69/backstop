"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { marketName, type TouchMarketView } from "@backstop/core";
import { TradePanel } from "@/components/TradePanel";
import { Timeline } from "@/components/Timeline";
import { useApp } from "@/components/Providers";
import { StatsStrip } from "@/components/StatsStrip";
import { AssetIcon, BackLink, ErrorNote, Skeleton, StatusChip } from "@/components/ui";
import { countdown, distanceFrac, marketStatus, pct, price, shortAddr, usd } from "@/lib/format";
import { dateLabel, marketSentence } from "@/lib/marketText";
import { useAsync, useNow } from "@/lib/hooks";
import { INSTANT_PAYOUT } from "@/lib/instantPayout";

const PAID_AT_TOUCH = INSTANT_PAYOUT ? "Paid from the vault reserve within about a minute, or at expiry if the reserve is used up." : "Cover pays at expiry.";

interface Step {
  title: string;
  detail: string;
  reached: boolean;
}

function steps(m: TouchMarketView, now: number): Step[] {
  const expired = now >= m.endTs;
  return [
    { title: "Listed", detail: dateLabel(m.startTs), reached: true },
    {
      title: "Touch recorded",
      detail: m.touched
        ? m.touchPrice !== undefined && m.touchTime
          ? `Touched at ${price(m.touchPrice)} on ${dateLabel(m.touchTime)}. ${PAID_AT_TOUCH}`
          : `The price touched ${price(m.barrier)}. ${PAID_AT_TOUCH}`
        : "Not touched yet",
      reached: m.touched,
    },
    { title: "Expiry", detail: `${dateLabel(m.endTs)}, plus a 10 minute grace period for late proofs`, reached: expired },
    {
      title: "Paid or lapsed",
      detail: m.resolved
        ? m.touched
          ? "Paid 1 USDC per cover"
          : "Lapsed. Cover expired worthless"
        : m.touched
          ? "Cover pays 1 USDC each"
          : "Cover pays 1 USDC each if touched, otherwise expires worthless",
      reached: m.resolved,
    },
  ];
}

export default function MarketDetailPage() {
  const params = useParams<{ address: string }>();
  const { data } = useApp();
  const now = useNow(1000);
  const markets = useAsync(() => data.fetchTouchMarkets(), [data]);
  const spots = useAsync(() => data.getSpotPrices(), [data]);

  const market = markets.data?.find((m) => m.address === params.address);

  if (markets.loading && !markets.data)
    return (
      <div className="page" aria-busy="true">
        <Skeleton className="h-[20px] w-28" />
        <Skeleton className="h-[84px]" />
        <Skeleton className="h-[55px]" />
        <Skeleton className="h-96" />
      </div>
    );
  if (markets.error) return <ErrorNote message={markets.error} />;
  if (!market) {
    return (
      <div className="card-pad flex flex-col items-start gap-4">
        <p className="text-mist">No market with that address. It may have been closed, or the link is incomplete.</p>
        <Link href="/markets" className="btn-ghost">
          See all markets
        </Link>
      </div>
    );
  }

  const status = marketStatus(market, now);
  const spot = spots.data?.[market.asset];
  const op = market.direction === "down" ? "at or below" : "at or above";
  const flow = steps(market, now);

  return (
    <div className="page">
      <div className="-mb-4 md:-mb-6">
      <BackLink href="/markets">All markets</BackLink>
      </div>

      <div className="flex items-start gap-4">
        <AssetIcon asset={market.asset} size={36} />
        <div className="min-w-0">
          <h1 className="t-title num" data-testid="market-title">
            {marketSentence(market)}
          </h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-mist">
            <span className="num">{now < market.endTs ? `before ${dateLabel(market.endTs)}` : `expired ${dateLabel(market.endTs)}`}</span>
            <StatusChip status={status} />
            <span className="t-mono text-fog">{marketName(market.asset, market.direction, market.barrier, market.endTs)}</span>
          </div>
        </div>
      </div>

      <StatsStrip
        items={[
          { label: "Touch probability", value: pct(market.yesPrice, 1), count: { value: market.yesPrice, format: (n) => pct(n, 1) }, sub: `1 cover costs ${market.yesPrice.toFixed(3)} USDC` },
          {
            label: "Cover line",
            value: price(market.barrier),
            sub: spot ? `${pct(Math.abs(distanceFrac(spot, market.barrier)))} ${market.direction === "down" ? "below" : "above"} mark ${price(spot)}` : "–",
          },
          now < market.endTs
            ? { label: "Expires in", value: countdown(market.endTs, now), sub: dateLabel(market.endTs) }
            : { label: "Expired", value: dateLabel(market.endTs).replace(" UTC", ""), sub: "UTC" },
          { label: "Pool liquidity", value: usd(market.liquidityUsd, 0), count: { value: market.liquidityUsd, format: (n) => usd(n, 0) } },
        ]}
      />

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <section className="card-pad">
            <h2 className="t-h3">How this market resolves</h2>
            <Timeline steps={flow} />
            <p className="mt-6 max-w-[62ch] text-[14.5px] leading-relaxed text-mist">
              Each cover pays 1 USDC if the Pyth {market.asset}/USD price is {op} {price(market.barrier)} at any publish time between{" "}
              {dateLabel(market.startTs)} and {dateLabel(market.endTs)}. Anyone can post the touching Pyth update on-chain, and the program then
              resolves the market as paid at expiry. With no touch it lapses after a 10 minute grace period. {INSTANT_PAYOUT
                ? "Backstop pays touched cover from the vault reserve within about a minute of the touch, and at expiry if the reserve is used up. You can also sell it any time."
                : "Payment arrives at expiry, but after a touch the cover trades near 1 USDC, so you can sell early."}
            </p>
          </section>

          <section className="card-pad">
            <h2 className="t-h3 mb-2">Accounts</h2>
            <div>
              <div className="kv border-t">
                <span>Touch market</span>
                <span className="t-mono text-bone" title={market.address}>
                  {shortAddr(market.address, 8)}
                </span>
              </div>
              <div className="kv">
                <span>pm-AMM market</span>
                <span className="t-mono text-bone" title={market.pmMarket}>
                  {shortAddr(market.pmMarket, 8)}
                </span>
              </div>
            </div>
          </section>
        </div>

        <div className="lg:col-span-5">
          <TradePanel market={market} />
        </div>
      </div>
    </div>
  );
}
