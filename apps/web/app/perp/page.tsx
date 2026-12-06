import type { Metadata } from "next";
import Link from "next/link";
import { CopyLink } from "@/components/ShareCoverLink";

const title = "Cover my perp";
const description = "Paste a wallet: Backstop reads its Jupiter Perps positions and offers cover that pays before each liquidation price. Devnet.";
export const metadata: Metadata = { title, description, openGraph: { title, description }, twitter: { card: "summary_large_image", title, description } };

export default function PerpStartPage() {
  return (
    <div className="mx-auto max-w-xl py-12" data-testid="perp-page">
      <p className="text-xs uppercase tracking-widest opacity-60">Backstop · devnet</p>
      <h1 className="mt-2 font-display text-4xl">Cover my perp</h1>
      <p className="mt-3 text-sm opacity-80">
        Paste a wallet with open Jupiter Perps positions. Backstop finds the cover line that touches before each liquidation price, so the cover pays while the position is still open.
      </p>
      <form action="/" method="get" className="mt-6 flex flex-wrap gap-3">
        <input name="wallet" required placeholder="Wallet address" className="min-w-0 flex-1 rounded border bg-transparent px-3 py-2" aria-label="Wallet address" />
        <button type="submit" className="rounded border px-4 py-2 transition hover:border-current">Find my perps</button>
      </form>
      <div className="mt-6"><CopyLink path="/perp" label="Copy this Blink link" /></div>
      <p className="mt-8 text-xs opacity-60">
        On a Blink-enabled wallet or feed this link reads your positions and buys cover in one tap. Positions are read from Solana mainnet, read only; cover is on devnet with test USDC. <Link href="/try" className="underline">Get free test USDC</Link>.
      </p>
    </div>
  );
}
