import type { Metadata } from "next";
import { PageTitle } from "@/components/ui";
import { DataTable, LegalSection } from "@/components/legal";

export const metadata: Metadata = { title: "Fees | Backstop" };

export default function FeesPage() {
  return (
    <div className="page">
      <PageTitle title="Fees" sub="One trading fee, split two ways. Nothing else from us." />

      <LegalSection title="What you pay">
        <DataTable
          head={["Fee", "Amount", "Who gets it"]}
          rows={[
            ["Swap fee on every buy and sell", "2% of the USDC side", "Half (1%) to the pm-AMM protocol. Half (1%) to Backstop's underwriter vault."],
            ["Payout fee", "0%", "None. Claiming or being paid pays the full 1 USDC per cover token."],
            ["Vault deposit and withdrawal", "0%", "None. Underwriters only pay the network fee."],
            ["Network fees", "Solana transaction fees, and account rent where an account has to be created", "Solana validators. Rent is returned when an account is closed."],
          ]}
        />
        <p>
          The 2% is charged by the pm-AMM program on the USDC side of the swap. The premium you see on the Protect page already includes it. The vault share
          is how underwriters are paid for the risk they carry.
        </p>
      </LegalSection>

      <LegalSection title="Worked example">
        <p>
          You buy cover worth $1,000 at a 2.4% premium. The cover is 1,000 cover tokens, and each pays 1 USDC if the line is touched.
        </p>
        <DataTable
          head={["Step", "Amount"]}
          rows={[
            ["Premium you pay, fee included", "$24.00"],
            ["Of which swap fee, at most (2% of $24.00)", "$0.48, split $0.24 to pm-AMM and $0.24 to the vault"],
            ["Paid if the line is touched", "$1,000.00"],
            ["Paid if it is not touched", "$0.00, and the $24.00 is spent"],
            ["Fee on the payout", "$0.00"],
          ]}
        />
        <p>
          The premium itself is the market price, set by buyers and sellers in the pool. It is not a Backstop charge. If you sell the cover before expiry you
          pay the 2% fee again on the USDC you receive.
        </p>
      </LegalSection>
    </div>
  );
}
