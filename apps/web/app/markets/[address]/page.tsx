"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { marketName } from "@backstop/core";
import { TradePanel } from "@/components/TradePanel";
import { useApp } from "@/components/Providers";
import { AssetIcon, BackLink, DirectionChip, ErrorNote, Skeleton, Stat, StatusChip } from "@/components/ui";
import { countdown, dateTime, distanceFrac, marketStatus, pct, price, shortAddr, usd } from "@/lib/format";
import { useAsync, useNow } from "@/lib/hooks";

export default function MarketDetailPage() {
  const params = useParams<{ address: string }>();
  const { data } = useApp();
  const now = useNow(1000);
  const markets = useAsync(() => data.fetchTouchMarkets(), [data]);
  const spots = useAsync(() => data.getSpotPrices(), [data]);

  const market = markets.data?.find((m) => m.address === params.address);

  if (markets.loading && !markets.data) return <Skeleton className="h-96" />;
  if (markets.error) return <ErrorNote message={markets.error} />;
  if (!market) {
    return (
      <div className="card-pad text-center">
        <p className="text-dim">No market with that address.</p>
        <Link href="/markets" className="btn-ghost mt-3">
          Back to markets
        </Link>
      </div>
    );
  }

  const status = marketStatus(market, now);
  const spot = spots.data?.[market.asset];
  const op = market.direction === "down" ? "at or below" : "at or above";

  return (
    <div className="space-y-6">
      <BackLink href="/markets">All markets</BackLink>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <AssetIcon asset={market.asset} size={40} />
          <div>
            <h1 className="num text-xl font-semibold" data-testid="market-title">
              {marketName(market.asset, market.direction, market.barrier, market.endTs)}
            </h1>
            <div className="mt-1 flex items-center gap-2">
              <DirectionChip direction={market.direction} />
              <StatusChip status={status} />
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Touch probability (YES)" value={pct(market.yesPrice, 1)} sub={`YES trades at ${market.yesPrice.toFixed(3)} USDC`} tone="mint" />
        <Stat
          label="Barrier"
          value={price(market.barrier)}
          sub={spot ? `${pct(Math.abs(distanceFrac(spot, market.barrier)))} ${market.direction === "down" ? "below" : "above"} spot ${price(spot)}` : "…"}
        />
        <Stat label="Expires in" value={countdown(market.endTs, now)} sub={dateTime(market.endTs)} />
        <Stat label="Pool liquidity" value={usd(market.liquidityUsd, 0)} sub="pm-AMM pool, USDC" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-4">
          <div className="card-pad">
            <h2 className="text-sm font-semibold">How this market resolves</h2>
            <p className="mt-2 text-sm leading-relaxed text-dim">
              YES pays 1 USDC per token if the Pyth {market.asset}/USD price is {op} {price(market.barrier)} at any publish time between{" "}
              {dateTime(market.startTs)} and {dateTime(market.endTs)}. Anyone can post the touching Pyth update on-chain; the program then resolves the
              market YES at expiry. With no touch, it resolves NO after a 10 minute grace period. Payout arrives at expiry, but after a touch YES trades near 1, so you can sell early.
            </p>
          </div>
          <div className="card-pad">
            <h2 className="mb-2 text-sm font-semibold">Accounts</h2>
            <div className="space-y-1 font-mono text-xs text-dim">
              <div>Touch market: {shortAddr(market.address, 8)}</div>
              <div>pm-AMM market: {shortAddr(market.pmMarket, 8)}</div>
            </div>
          </div>
        </div>
        <TradePanel market={market} />
      </div>
    </div>
  );
}
