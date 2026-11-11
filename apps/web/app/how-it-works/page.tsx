import Link from "next/link";
import { PageTitle } from "@/components/ui";
import { ScrollStory, type StoryStep } from "@/components/ScrollStory";
import { Reveal } from "@/components/motion";
import { INSTANT_PAYOUT } from "@/lib/instantPayout";

const STEPS: StoryStep[] = [
  {
    title: "The touch rule",
    t: 2400,
    body: (
      <p>
        Cover pays if the price touches the cover line at any moment before expiry. The line is set just before your liquidation price. A touch is enough; the
        price does not have to stay there.
      </p>
    ),
  },
  {
    title: "Resolved by Pyth, with no human involved",
    t: 3700,
    body: (
      <p>
        Anyone can post the Pyth price update that proves the touch. The program checks it on chain and latches the market as touched. Nobody votes and nobody
        files a claim.
      </p>
    ),
  },
  {
    title: "The grace period",
    t: 4700,
    body: (
      <p>
        After expiry there is a 10 minute window for late proofs of a touch that happened in time. Then the market settles for good.
      </p>
    ),
  },
  {
    title: INSTANT_PAYOUT ? "Payout comes at the touch" : "Payout comes at expiry",
    t: 5600,
    body: (
      <p>
        {INSTANT_PAYOUT
          ? "Cover pays 1 USDC each. Once the touch is posted, the vault buys your cover for 1 USDC and the money reaches your wallet within about a minute. If the vault reserve is used up, it pays at expiry instead."
          : "Cover pays 1 USDC each at expiry, not at the touch. After a touch the cover trades near 1 USDC, so you can sell it straight away."}
      </p>
    ),
  },
  {
    title: "Who takes the other side",
    t: 5600,
    body: (
      <p>
        Underwriters fund each pool through the vault. They earn swap fees and lose when lines are touched.{" "}
        <Link href="/underwrite" className="text-bone underline underline-offset-[3px] hover:text-brasshi">
          Underwrite
        </Link>
      </p>
    ),
  },
];

const RISKS = [
  "A single Pyth wick can trigger a touch. That is the same behavior as a liquidation engine, and we accept it.",
  "Cover is not a guarantee against all losses. Your venue may liquidate you at a different price than the cover line, or on a different oracle.",
  "pm-AMM is unaudited and upgradeable by a single key. Keep amounts small.",
  "Underwriters can lose money in an epoch. Touch markets settle to 0 or 1 quickly.",
  "Premiums are priced by the market, so cover near the current price is expensive. That is the market saying a touch is likely.",
  "This demo runs on devnet with test funds.",
];

export default function HowItWorksPage() {
  return (
    <div className="page">
      <PageTitle title="How it works" sub="One rule, one oracle, no claim forms." />
      <ScrollStory steps={STEPS} />

      <Reveal as="section" className="card-pad">
        <h2 className="t-title">Risks</h2>
        <ul className="mt-4">
          {RISKS.map((r) => (
            <li key={r} className="max-w-[72ch] border-b border-seam py-3 text-mist first:border-t">
              {r}
            </li>
          ))}
        </ul>
      </Reveal>

      <Reveal className="flex flex-wrap gap-3">
        <Link href="/" className="btn-primary">
          Protect a position
        </Link>
        <Link href="/markets" className="btn-ghost">
          See the markets
        </Link>
      </Reveal>
    </div>
  );
}
