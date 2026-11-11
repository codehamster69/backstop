import type { Metadata } from "next";
import Link from "next/link";
import { PageTitle } from "@/components/ui";
import { LegalSection, PlainList } from "@/components/legal";

export const metadata: Metadata = { title: "Terms | Backstop" };

export default function TermsPage() {
  return (
    <div className="page">
      <PageTitle title="Terms of use" sub="Plain-language draft, not reviewed by a lawyer." />

      <LegalSection title="The short version">
        <PlainList
          items={[
            "Backstop is experimental software. It is provided as is, with no warranty of any kind, and it can fail or lose your money.",
            <>
              A cover is a prediction-market token on the pm-AMM program. It is not an insurance contract, and it is not issued by an insurer. Nobody is
              obliged to make you whole for a loss. Read the <Link className="text-bone underline underline-offset-[3px] hover:text-brasshi" href="/risks">risks</Link>.
            </>,
            "Backstop may not be available where it is prohibited. You must not use it where it is not allowed.",
            "You are responsible for your own compliance with the laws and taxes that apply to you, and for the security of your wallet and keys.",
            "Nothing on this site is financial, investment, legal or tax advice.",
            "The software and its contracts can change or stop. Prices, markets and availability can change without notice.",
            "To the extent the law allows, the Backstop team is not liable for losses from using the site or the contracts.",
          ]}
        />
        <p>
          &ldquo;The Backstop team&rdquo; is the operator of this site. Operator details will be added here when they exist. Questions: open an issue on{" "}
          <a className="text-bone underline underline-offset-[3px] hover:text-brasshi" href="https://github.com/codehamster69/backstop" target="_blank" rel="noreferrer">
            GitHub
          </a>
          .
        </p>
      </LegalSection>
    </div>
  );
}
