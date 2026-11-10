"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CLUSTER, DATA_MODE, PM_AMM_FAUCET_URL } from "@/lib/config";
import { num, shortAddr } from "@/lib/format";
import { useAsync } from "@/lib/hooks";
import { useApp } from "./Providers";

const NAV = [
  { href: "/", label: "Protect" },
  { href: "/markets", label: "Markets" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/underwrite", label: "Underwrite" },
  { href: "/how-it-works", label: "How it works" },
];

export function ClusterBanner() {
  const devnet = CLUSTER === "devnet";
  return (
    <div
      data-testid="cluster-banner"
      className={`border-b px-4 py-1.5 text-center text-xs ${devnet ? "border-amber/30 bg-amber/10 text-amber" : "border-coral/30 bg-coral/10 text-coral"}`}
    >
      <span className="font-semibold uppercase tracking-wider">{devnet ? "Devnet" : "Mainnet"}</span>
      <span className="mx-2 opacity-60">·</span>
      {devnet ? "test funds only, nothing here has real value" : "real funds"}
      {DATA_MODE === "mock" && (
        <>
          <span className="mx-2 opacity-60">·</span>
          <span data-testid="mock-pill">mock data</span>
        </>
      )}
      {devnet && (
        <>
          <span className="mx-2 opacity-60">·</span>
          <a href={PM_AMM_FAUCET_URL} target="_blank" rel="noreferrer" className="font-semibold underline underline-offset-2">
            Get test USDC ↗
          </a>
        </>
      )}
    </div>
  );
}

function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5" aria-label="Backstop home">
      <svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden>
        <path d="M13 2 4 5.5v6.2c0 5.4 3.6 9.9 9 12.3 5.4-2.4 9-6.9 9-12.3V5.5L13 2Z" fill="#0e1218" stroke="#3ddc97" strokeWidth="1.6" />
        <path d="M7.5 15.5 11 12l3 2.5 4.5-5" stroke="#3ddc97" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="text-lg font-semibold tracking-tight">Backstop</span>
    </Link>
  );
}

function Balance() {
  const { account, data } = useApp();
  const { data: bal } = useAsync(
    async () => (account.address ? data.getUsdcBalance(account.address) : null),
    [account.address, data],
  );
  if (bal == null) return null;
  return (
    <span className="num hidden rounded-lg border border-line bg-raised px-2.5 py-1.5 text-xs text-dim sm:inline" data-testid="usdc-balance">
      {num(bal)} {CLUSTER === "devnet" ? "mUSDC" : "USDC"}
    </span>
  );
}

function AccountButton() {
  const { account } = useApp();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  if (!account.address) {
    return (
      <button className="btn-primary !py-1.5" onClick={account.connect} data-testid="connect-button">
        Connect wallet
      </button>
    );
  }
  return (
    <div className="relative" ref={ref}>
      <button className="btn-ghost !py-1.5" onClick={() => setOpen((o) => !o)} data-testid="account-button" aria-expanded={open}>
        <span className="h-2 w-2 rounded-full bg-mint" />
        <span className="num">{account.isDemo ? "Demo wallet" : shortAddr(account.address)}</span>
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-56 rounded-lg border border-line bg-panel p-2 shadow-xl">
          <div className="px-2 py-1 font-mono text-xs text-dim">{shortAddr(account.address, 6)}</div>
          <button
            className="w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-raised"
            onClick={() => {
              setOpen(false);
              account.disconnect();
            }}
            data-testid="disconnect-button"
          >
            Disconnect
          </button>
        </div>
      )}
    </div>
  );
}

export function Header() {
  const path = usePathname();
  return (
    <header className="sticky top-0 z-10 border-b border-line bg-bg/85 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
        <div className="flex items-center gap-8">
          <Logo />
          <nav className="hidden items-center gap-1 md:flex" aria-label="Main">
            {NAV.map((n) => {
              const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  aria-current={active ? "page" : undefined}
                  className={`rounded-md px-3 py-1.5 text-sm transition ${active ? "bg-raised text-ink" : "text-dim hover:text-ink"}`}
                >
                  {n.label}
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="flex items-center gap-2">
          <Balance />
          <AccountButton />
        </div>
        <nav className="-mx-1 flex w-full gap-1 overflow-x-auto md:hidden" aria-label="Main mobile">
          {NAV.map((n) => {
            const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm ${active ? "bg-raised text-ink" : "text-dim"}`}
              >
                {n.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
