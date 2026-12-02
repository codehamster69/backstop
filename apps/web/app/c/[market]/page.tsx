import type { Metadata } from "next";
import Link from "next/link";
import { loadLine } from "./loader";
import { CopyLink } from "@/components/ShareCoverLink";
import { dateLabel, marketSentence } from "@/lib/marketText";
import { price, usd } from "@/lib/format";

export const dynamic = "force-dynamic";

type P = { params: { market: string } };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const m = await loadLine(params.market);
  const title = m ? `Cover: ${marketSentence(m)}` : "Backstop cover line";
  const description = m
    ? `Pays the full cover amount if ${m.asset} touches ${price(m.barrier)} before ${dateLabel(m.endTs)}. Devnet.`
    : "Liquidation cover for perp traders on Solana. Devnet.";
  return { title, description, openGraph: { title, description }, twitter: { card: "summary_large_image", title, description } };
}

export default async function SharePage({ params }: P) {
  const m = await loadLine(params.market);
  if (!m) {
    return (
      <div className="mx-auto max-w-xl py-16">
        <h1 className="font-display text-3xl">This cover line is closed</h1>
        <p className="mt-3 text-sm opacity-70">Lines expire and new ones are listed every day.</p>
        <Link href="/markets" className="mt-6 inline-block underline">See live lines</Link>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-xl py-12" data-testid="share-page">
      <p className="text-xs uppercase tracking-widest opacity-60">Backstop cover · devnet</p>
      <h1 className="mt-2 font-display text-4xl">{marketSentence(m)}</h1>
      <p className="mt-3 text-sm opacity-80">
        Expires {dateLabel(m.endTs)}. If the price touches the line, your cover pays its full amount in USDC. Today&apos;s price: {Math.round(m.yesPrice * 100)}c per $1 of cover, depth {usd(m.liquidityUsd, 0)}.
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-4">
        <Link href={`/markets/${m.address}`} className="rounded border px-4 py-2 transition hover:border-current" data-testid="share-buy">Buy cover</Link>
        <CopyLink path={`/c/${params.market}`} label="Copy cover link" />
      </div>
      <p className="mt-8 text-xs opacity-60">
        On a Blink-enabled wallet or feed this link is a one-tap buy. Test USDC only. <Link href="/try" className="underline">Get free test USDC</Link>.
      </p>
    </div>
  );
}
