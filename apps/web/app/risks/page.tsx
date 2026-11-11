import type { Metadata } from "next";
import Link from "next/link";
import { PageTitle } from "@/components/ui";
import { DataTable, LegalSection, PlainList } from "@/components/legal";
import { INSTANT_PAYOUT } from "@/lib/instantPayout";

export const metadata: Metadata = { title: "Risks | Backstop" };

const link = "text-bone underline underline-offset-[3px] hover:text-brasshi";
const SECURITY_URL = "https://github.com/codehamster69/backstop/blob/main/docs/SECURITY.md";

export default function RisksPage() {
  const payout = INSTANT_PAYOUT
    ? "When a touch is posted, Backstop tries to pay you straight away from the vault's payout reserve. That depends on the reserve having enough in it. If it does not, your cover pays at expiry instead."
    : "Cover pays at expiry, not at the touch. After a touch the cover token trades near 1 USDC, so you can also sell it early, at the market price and with the 2% swap fee.";

  return (
    <div className="page">
      <PageTitle title="Risks" sub="Read this before you buy or deposit. Keep amounts small." />

      <LegalSection title="If you buy cover">
        <PlainList
          items={[
            "Cover is priced by a market. It can cost more than it pays out, and if the line is never touched the premium is gone.",
            "The cover line is a Pyth price. Your venue (for example Jupiter Perps) liquidates on its own oracle, so the two can differ slightly. That gap is basis risk: you can be liquidated without the line being touched, or the line can be touched without you being liquidated.",
            "Cover is for a fixed window and a fixed line. It does not follow your position if you add margin, change size or close it.",
            payout,
            <>
              A touch must be posted on chain with a Pyth price update. The keeper does this, and anyone can. If nobody does before the grace period ends, the market
              resolves as not touched. Check the keeper on{" "}
              <Link className={link} href="/status">
                Status
              </Link>
              .
            </>,
            "A single Pyth price print through the line counts as a touch, even for a moment.",
          ]}
        />
      </LegalSection>

      <LegalSection title="If you underwrite">
        <PlainList
          items={[
            "You lose when lines are touched. Touch markets settle to 0 or 1 quickly, and after a touch the pool can keep trading until it resolves.",
            "Fees may not make up for those losses.",
            "Deposits and withdrawals only happen between epochs, while the vault is Open. While an epoch is Live your money is allocated to markets and cannot be withdrawn.",
            "Keep your deposit small. You can lose all of it.",
          ]}
        />
      </LegalSection>

      <LegalSection title="For everyone">
        <PlainList
          items={[
            <>
              Backstop is unaudited. It has had a review by its own builders, not an independent audit. The findings and accepted risks are in the{" "}
              <a className={link} href={SECURITY_URL} target="_blank" rel="noreferrer">
                security review
              </a>
              .
            </>,
            "pm-AMM, the program that holds all cover tokens and pool funds, is unaudited and can be upgraded by a single key we do not control. That key could change swap or claim logic and take the funds in every pool. Backstop cannot defend against this.",
            "Admin (the program upgrade authority) can rotate the keeper, change the fee destination and the grace period, write off allocations that never resolve, and upgrade the program. It is trusted.",
            "The keeper creates markets, prices them, sizes vault allocations and posts touches. A stolen keeper key could drain vault capital allocated in an epoch; the admin would rotate the key in response. It cannot move vault funds outside Backstop pools or change the config.",
            "We trust Pyth and Wormhole: a wrong price resolves a market wrongly.",
          ]}
        />
      </LegalSection>

      <LegalSection title="How cover compares">
        <p>Backstop is one tool among several. Each of these protects a leveraged position differently.</p>
        <DataTable
          head={["", "Backstop cover", "Stop-loss", "Lower leverage", "Buy a put option"]}
          rows={[
            [
              "Pays out if a wick takes you to liquidation",
              "Yes, if the line is touched. Basis risk applies.",
              "No. It closes you at the stop, which a wick can trigger too, and you take that loss.",
              "Avoids it: liquidation sits further away.",
              "Yes, if strike and expiry fit.",
            ],
            ["Cost known up front", "Yes, the premium (swap fee included)", "Free to set, but the exit price is not known", "No premium, but you earn less on the same capital", "Yes, the premium"],
            ["Keeps your position size", "Yes", "No, it closes the position", "No, the position is smaller", "Yes"],
            ["Available on Solana today", "Yes, on devnet. Unaudited.", "Yes, on most perp venues", "Yes, on any perp venue", "Depends on the venue and the asset"],
            ["Needs no counterparty approval", "Yes, you swap against a pool", "Yes", "Yes", "Depends on the venue"],
          ]}
        />
        <p>
          A stop-loss and lower leverage are simpler and cost nothing up front. They are often the better choice. Cover is for traders who want to keep the full
          position and pay a known price to be paid if a wick comes.
        </p>
      </LegalSection>
    </div>
  );
}
