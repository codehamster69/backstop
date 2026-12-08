import type { Metadata } from "next";
import Link from "next/link";
import { CopyLink } from "@/components/ShareCoverLink";
import { shortAddr } from "@/lib/format";

type P = { params: { wallet: string } };

export function generateMetadata({ params }: P): Metadata {
  const title = `Cover my perp: ${shortAddr(params.wallet, 4)}`;
  const description = "Cover for this wallet's Jupiter perps that pays before liquidation. One tap on a Blink-enabled feed. Devnet.";
  return { title, description, openGraph: { title, description }, twitter: { card: "summary_large_image", title, description } };
}

export default function PerpWalletPage({ params }: P) {
  return (
    <div className="mx-auto max-w-xl py-12" data-testid="perp-wallet-page">
      <p className="text-xs uppercase tracking-widest opacity-60">Backstop · devnet</p>
      <h1 className="mt-2 font-display text-4xl">Cover my perp</h1>
      <p className="mt-3 text-sm opacity-80">
        Cover for the Jupiter Perps positions of <span className="font-mono">{shortAddr(params.wallet, 6)}</span>, on the line that touches before each liquidation price.
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-4">
        <Link href={`/?wallet=${encodeURIComponent(params.wallet)}`} className="rounded border px-4 py-2 transition hover:border-current" data-testid="perp-open">See positions and cover</Link>
        <CopyLink path={`/perp/${params.wallet}`} label="Copy cover-my-perp link" />
      </div>
      <p className="mt-8 text-xs opacity-60">
        On a Blink-enabled wallet or feed this link is a one-tap buy. Positions are read from Solana mainnet, read only; cover is on devnet with test USDC. <Link href="/try" className="underline">Get free test USDC</Link>.
      </p>
    </div>
  );
}
