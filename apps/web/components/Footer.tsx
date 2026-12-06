import Link from "next/link";
import { CLUSTER } from "@/lib/config";
import { INSTANT_PAYOUT } from "@/lib/instantPayout";

const REPO = "https://github.com/codehamster69/backstop";
const LINKS: { label: string; href: string; external?: boolean }[] = [
  { label: "Risks", href: "/risks" },
  { label: "Fees", href: "/fees" },
  { label: "Terms", href: "/terms" },
  { label: "Live proof", href: "/proof" },
  { label: "Status", href: "/status" },
  { label: "Alerts", href: "/alerts" },
  { label: "Security review", href: `${REPO}/blob/main/docs/SECURITY.md`, external: true },
  { label: "GitHub", href: REPO, external: true },
];
const cls = "text-mist underline underline-offset-[3px] hover:text-bone";

export function Footer() {
  return (
    <footer className="t-fine mx-auto flex max-w-[1200px] flex-col gap-3 px-4 pb-12 pt-4 md:px-6">
      <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2">
        {LINKS.map((l) =>
          l.external ? (
            <a key={l.label} href={l.href} target="_blank" rel="noreferrer" className={cls}>
              {l.label}
            </a>
          ) : (
            <Link key={l.label} href={l.href} className={cls}>
              {l.label}
            </Link>
          ),
        )}
      </nav>
      <p data-testid="cluster-notice">{CLUSTER === "devnet" ? "Devnet. Test money only." : "Mainnet. Unaudited. Use small amounts."}</p>
      <p>
        Backstop is experimental software built on the unaudited pm-AMM program.{" "}
        {INSTANT_PAYOUT ? "Cover pays at the touch when the vault reserve allows, otherwise at expiry." : "Cover pays at expiry, not at the touch."} Not financial
        advice.
      </p>
    </footer>
  );
}
