"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
  // The test-money trial exists on devnet builds only.
  ...(CLUSTER === "devnet" && DATA_MODE === "live" ? [{ href: "/try", label: "Try" }] : []),
];

export function ClusterBanner() {
  const devnet = CLUSTER === "devnet";
  return (
    <div data-testid="cluster-banner" className="t-fine border-b border-seam">
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-4 gap-y-1 px-4 py-1.5 md:px-6">
        <span className={devnet ? "font-medium text-mist" : "font-medium text-flare"}>{devnet ? "Devnet" : "Mainnet"}</span>
        <span>{devnet ? "Test funds only. Nothing here has real value." : "Real funds."}</span>
        {DATA_MODE === "mock" && <span data-testid="mock-pill">Mock data</span>}
        {devnet && (
          <a href={PM_AMM_FAUCET_URL} target="_blank" rel="noreferrer" className="text-mist underline underline-offset-[3px] hover:text-bone">
            Get test USDC
          </a>
        )}
      </div>
    </div>
  );
}

function Logo() {
  return (
    <Link href="/" className="inline-flex items-center gap-2.5" aria-label="Backstop home">
      <svg width="30" height="30" viewBox="0 0 32 32" fill="none" aria-hidden>
        <circle cx="16" cy="13" r="7.5" fill="#EFE9DC" />
        <rect x="3" y="21.5" width="26" height="4" rx="1" fill="#E8B04A" />
      </svg>
      <span className="font-display" style={{ fontSize: 23, fontWeight: 500, letterSpacing: "-0.02em", fontVariationSettings: '"opsz" 40' }}>
        Backstop
      </span>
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
    <span className="num hidden text-[13.5px] text-mist sm:inline" data-testid="usdc-balance">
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
      <button className="btn-ghost btn-sm" onClick={account.connect} data-testid="connect-button">
        Connect wallet
      </button>
    );
  }
  return (
    <div className="relative" ref={ref}>
      <button className="btn-ghost btn-sm" onClick={() => setOpen((o) => !o)} data-testid="account-button" aria-expanded={open}>
        <span className={account.isDemo ? "" : "t-mono"}>{account.isDemo ? "Demo wallet" : shortAddr(account.address)}</span>
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-56 rounded-ctl border border-seam bg-hull p-2">
          <div className="t-mono px-2 py-1 text-mist">{shortAddr(account.address, 6)}</div>
          <button
            className="w-full rounded-tag px-2 py-1.5 text-left text-sm hover:bg-hull2"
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

const useIso = typeof window === "undefined" ? useEffect : useLayoutEffect;

function NavLinks({ path, className, label }: { path: string; className: string; label: string }) {
  const wrap = useRef<HTMLElement>(null);
  const [bar, setBar] = useState<{ x: number; w: number } | null>(null);
  const [animate, setAnimate] = useState(false);

  // Measure the current link and slide one underline to it. Hidden navs (display: none) measure 0 and are skipped.
  useIso(() => {
    const place = () => {
      const el = wrap.current?.querySelector<HTMLElement>('a[aria-current="page"]');
      if (!el || !el.offsetWidth) return setBar(null);
      setBar({ x: el.offsetLeft, w: el.offsetWidth });
    };
    place();
    window.addEventListener("resize", place);
    const fonts = document.fonts?.ready.then(place);
    void fonts;
    return () => window.removeEventListener("resize", place);
  }, [path]);
  useEffect(() => {
    const id = requestAnimationFrame(() => setAnimate(true));
    return () => cancelAnimationFrame(id);
  }, []);

  return (
    <nav ref={wrap} className={`nav-slide ${className}`} aria-label={label}>
      {NAV.map((n) => {
        const active = n.href === "/" ? path === "/" : path.startsWith(n.href);
        return (
          <Link key={n.href} href={n.href} aria-current={active ? "page" : undefined} className="nav-link">
            {n.label}
          </Link>
        );
      })}
      <span
        className="nav-slider"
        aria-hidden
        data-ready={bar ? (animate ? "true" : "first") : "false"}
        style={bar ? { transform: `translateX(${bar.x}px)`, width: bar.w } : undefined}
      />
    </nav>
  );
}

export function Header() {
  const path = usePathname();
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  return (
    <header className="site-header" data-scrolled={scrolled}>
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-9 gap-y-3 px-4 py-4 md:px-6">
        <Logo />
        <NavLinks path={path} className="hidden items-center gap-x-[26px] md:flex" label="Main" />
        <div className="ml-auto flex items-center gap-3">
          <Balance />
          <AccountButton />
        </div>
        <NavLinks path={path} className="flex w-full justify-between gap-x-3 overflow-x-auto text-[13.5px] md:hidden [&_a]:!text-[13.5px]" label="Main mobile" />
      </div>
    </header>
  );
}
