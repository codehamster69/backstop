"use client";

import Link from "next/link";
import { ExplorerLink } from "@/components/ui";
import { price, usd } from "@/lib/format";
import { dateLabel, marketSentence } from "@/lib/marketText";
import type { PaidCover } from "@/lib/data";

/** A cover the vault already paid, from the wallet's history: amount, time, touch price and the transaction. */
export function PaidRow({ p }: { p: PaidCover }) {
  const { market } = p;
  const touch =
    market.touchPrice !== undefined
      ? `${market.asset} touched ${price(market.touchPrice)}${market.touchTime ? ` on ${dateLabel(market.touchTime)}` : ""}`
      : `${market.asset} touched ${price(market.barrier)}`;
  return (
    <div
      data-testid="paid-row"
      className="grid min-h-[72px] items-center gap-x-[18px] gap-y-1.5 border-b border-seam py-3.5 text-[14.5px] [grid-template-columns:4px_minmax(0,1fr)_auto] md:[grid-template-columns:4px_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_132px]"
    >
      <i className="self-stretch rounded-[2px]" style={{ background: "var(--brass-hi)", boxShadow: "0 0 12px var(--brass)" }} />
      <div className="min-w-0">
        <Link href={`/markets/${market.address}`} className="num font-medium text-bone hover:underline">
          {marketSentence(market)}
        </Link>
        <small className="mt-0.5 block text-[13px] text-mist">{touch}</small>
      </div>
      <div className="num hidden md:block">
        Received {usd(p.usdc)}
        <small className="mt-0.5 block text-[13px] text-mist">{p.time ? dateLabel(p.time) : ""}</small>
      </div>
      <div className="hidden md:block">
        <span className="chip">
          <i />
          Paid at touch
        </span>
      </div>
      <div className="flex justify-end text-[13px] text-mist">
        <ExplorerLink signature={p.signature} />
      </div>
      <span className="md:hidden" />
      <div className="num col-span-2 flex items-center justify-between gap-3 text-[13px] text-mist md:hidden">
        <span>Received {usd(p.usdc)}{p.time ? `, ${dateLabel(p.time)}` : ""}</span>
        <span className="chip">Paid at touch</span>
      </div>
    </div>
  );
}
