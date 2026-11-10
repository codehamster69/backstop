import Link from "next/link";
import type { ReactNode } from "react";
import { PageTitle } from "@/components/ui";

function Section({ n, title, children }: { n: string; title: string; children: ReactNode }) {
  return (
    <section className="card-pad flex gap-5">
      <div className="num pt-0.5 text-sm text-mint">{n}</div>
      <div className="space-y-2 text-sm leading-relaxed text-dim">
        <h2 className="text-base font-semibold text-ink">{title}</h2>
        {children}
      </div>
    </section>
  );
}

function TouchDiagram() {
  return (
    <svg viewBox="0 0 640 220" className="w-full" role="img" aria-label="A price path touching a barrier inside the window, then resolving at expiry">
      {/* window and grace */}
      <rect x="40" y="20" width="440" height="150" fill="rgba(94,182,255,0.05)" stroke="#1e2631" />
      <rect x="480" y="20" width="110" height="150" fill="rgba(245,181,68,0.06)" stroke="#1e2631" strokeDasharray="4 4" />
      <text x="260" y="36" textAnchor="middle" fontSize="11" fill="#8b97a8">window: start → expiry</text>
      <text x="535" y="36" textAnchor="middle" fontSize="11" fill="#f5b544">grace period</text>
      {/* spot and barrier lines */}
      <line x1="40" x2="590" y1="62" y2="62" stroke="#8b97a8" strokeDasharray="2 4" />
      <text x="44" y="56" fontSize="10" fill="#8b97a8">spot at creation</text>
      <line x1="40" x2="590" y1="132" y2="132" stroke="#3ddc97" strokeWidth="1.5" />
      <text x="44" y="147" fontSize="11" fill="#3ddc97">barrier (touch = Pyth price ≤ barrier)</text>
      <line x1="40" x2="590" y1="160" y2="160" stroke="#ff5c6c" strokeDasharray="6 4" />
      <text x="44" y="175" fontSize="11" fill="#ff5c6c">your liquidation price</text>
      {/* price path */}
      <path d="M40 62 L90 70 L140 58 L190 82 L240 96 L290 90 L330 118 L362 134 L400 112 L450 98 L480 104" fill="none" stroke="#e7ecf3" strokeWidth="2" strokeLinejoin="round" />
      <circle cx="362" cy="134" r="5" fill="#3ddc97" />
      <text x="362" y="112" textAnchor="middle" fontSize="11" fill="#3ddc97">touch</text>
      <text x="362" y="100" textAnchor="middle" fontSize="10" fill="#8b97a8">record_touch(Pyth proof)</text>
      {/* expiry */}
      <line x1="480" x2="480" y1="20" y2="170" stroke="#5eb6ff" />
      <text x="480" y="192" textAnchor="middle" fontSize="11" fill="#5eb6ff">expiry → resolve YES, claim 1 USDC / token</text>
      <text x="40" y="192" fontSize="11" fill="#8b97a8">start</text>
    </svg>
  );
}

export default function HowItWorksPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageTitle
        title="How it works"
        sub="Backstop turns a prediction market into liquidation insurance: you buy a token that pays if the price touches a barrier before your liquidation price."
      />

      <div className="card-pad">
        <TouchDiagram />
      </div>

      <Section n="01" title="The touch rule">
        <p>
          Each cover is a YES token in a binary market such as <span className="num text-ink">SOL&lt;=142.50 by 2026-11-21 08:00Z</span>. YES pays 1 USDC if the
          Pyth price is at or beyond the barrier at <em>any</em> publish time inside the window: at or below for Down markets (cover for longs), at or above for
          Up markets (cover for shorts). It is a touch, not a close, which matches how liquidations behave.
        </p>
        <p>
          We pick the market whose barrier sits just before your liquidation price, so the payout arrives while there is still something to protect. Your
          coverage slider sets how many tokens you buy, from 25% to 100% of your collateral.
        </p>
      </Section>

      <Section n="02" title="Resolved by Pyth, with no human involved">
        <p>
          Anyone can post a Pyth price update that satisfies the barrier by calling <span className="num text-ink">record_touch</span>. The program checks that the
          account is owned by the Pyth receiver, fully verified, for the right feed, and published inside the window. It uses the raw price, not the confidence
          band. Backstop&apos;s program is the only resolver of its pm-AMM markets, so no admin can decide an outcome.
        </p>
      </Section>

      <Section n="03" title="The grace period">
        <p>
          At expiry the program resolves YES if a touch was recorded. If not, it waits a grace period (10 minutes by default) before resolving NO, so a keeper
          that was late can still prove a touch that happened inside the window.
        </p>
      </Section>

      <Section n="04" title="Payout comes at expiry">
        <p>
          pm-AMM cannot resolve before the market ends, so a touch is latched on-chain and applied at expiry. Claim 1 USDC per YES token from the
          {" "}<Link href="/portfolio" className="text-sky hover:underline">Portfolio</Link>. If you need cash sooner, the token trades: after a touch YES moves
          close to 1, so you can sell it on the <Link href="/markets" className="text-sky hover:underline">Markets</Link> page.
        </p>
      </Section>

      <Section n="05" title="Who takes the other side">
        <p>
          Underwriters deposit USDC into a vault that provides liquidity to the pm-AMM pools. They collect the creator share of swap fees but carry the loss
          when a barrier is touched. The{" "}
          <Link href="/underwrite" className="text-sky hover:underline">Underwrite</Link> page explains epochs: deposits open between them, and the vault locks
          while markets are live.
        </p>
      </Section>

      <Section n="06" title="Risks">
        <ul className="list-disc space-y-1 pl-5">
          <li>A single Pyth wick can trigger a touch. That is the same behavior as a liquidation engine, and we accept it.</li>
          <li>Cover is not a guarantee against all losses. Your venue may liquidate you at a different price than the barrier, or on a different oracle.</li>
          <li>pm-AMM is unaudited and upgradeable by a single key. Keep amounts small.</li>
          <li>Underwriters can lose money in an epoch. Touch markets settle to 0 or 1 quickly.</li>
          <li>Premiums are priced by the market, so cover near the current price is expensive. That is the market saying a touch is likely.</li>
          <li>This demo runs on devnet with test funds.</li>
        </ul>
      </Section>
    </div>
  );
}
