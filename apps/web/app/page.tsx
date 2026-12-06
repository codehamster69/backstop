"use client";

import { useEffect, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import type { PerpPosition } from "@backstop/core";
import { ManualForm } from "@/components/ManualForm";
import { PositionCard } from "@/components/PositionCard";
import { useApp } from "@/components/Providers";
import { CatchHero } from "@/components/brand/CatchHero";
import { EmptyMark } from "@/components/EmptyMark";
import { ErrorNote, Skeleton, Spinner } from "@/components/ui";
import { DEMO_WALLET } from "@/lib/constants";
import { messageOf, useAsync } from "@/lib/hooks";
import { shortAddr } from "@/lib/format";
import { INSTANT_PAYOUT } from "@/lib/instantPayout";
import { CoverPrices } from "@/components/proof/CoverPrices";
import { HowItDiffers } from "@/components/proof/HowItDiffers";
import { OpeningNumber } from "@/components/proof/LandingNumbers";
import dynamic from "next/dynamic";

// Below the fold: split out so first-load JS stays in budget.
const ProofPanel = dynamic(() => import("@/components/proof/ProofPanel").then((m) => m.ProofPanel));
const WickReport = dynamic(() => import("@/components/proof/LandingNumbers").then((m) => m.WickReport));

type Tab = "wallet" | "paste" | "manual";

function validAddress(s: string): boolean {
  try {
    new PublicKey(s);
    return s.length >= 32;
  } catch {
    return false;
  }
}

export default function ProtectPage() {
  const { account, data } = useApp();
  const [tab, setTab] = useState<Tab>("wallet");
  const [pasteInput, setPasteInput] = useState("");
  const [pasted, setPasted] = useState<{ address: string; positions: PerpPosition[] } | null>(null);
  const [pasteBusy, setPasteBusy] = useState(false);
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [manual, setManual] = useState<PerpPosition[]>([]);

  const markets = useAsync(() => data.fetchTouchMarkets({ activeOnly: true }), [data]);
  const spots = useAsync(() => data.getSpotPrices(), [data]);
  const walletPositions = useAsync(
    async () => (tab === "wallet" && account.address ? data.getPerpPositions(account.address) : []),
    [data, account.address, tab],
    { poll: false },
  );

  // `/?wallet=<address>` (from a cover-my-perp link) opens the paste tab on that wallet.
  useEffect(() => {
    const w = new URLSearchParams(window.location.search).get("wallet")?.trim();
    if (w && validAddress(w)) {
      setTab("paste");
      setPasteInput(w);
      void loadPasted(w);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadPasted(input?: string) {
    const a = (input ?? pasteInput).trim();
    setPasteError(null);
    setPasted(null);
    if (!validAddress(a)) return setPasteError("That does not look like a Solana address. Paste a base58 wallet address.");
    setPasteBusy(true);
    try {
      setPasted({ address: a, positions: await data.getPerpPositions(a) });
    } catch (e) {
      setPasteError(messageOf(e));
    } finally {
      setPasteBusy(false);
    }
  }

  const ready = markets.data && spots.data;
  const loadError = markets.error ?? spots.error;

  const tabBtn = (t: Tab, label: string) => (
    <button
      role="tab"
      aria-selected={tab === t}
      onClick={() => setTab(t)}
      className={`relative -mb-px py-2.5 text-[14.5px] transition-colors after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:origin-left after:bg-brass after:transition-transform after:duration-300 after:ease-out ${
        tab === t ? "text-bone after:scale-x-100" : "text-mist after:scale-x-0 hover:text-bone"
      }`}
      data-testid={`tab-${t}`}
    >
      {label}
    </button>
  );

  function cards(list: PerpPosition[], removable?: boolean, wallet?: string) {
    if (!ready) return <Skeleton className="h-[420px]" />;
    return (
      <div className="space-y-4">
        {list.map((p, i) => (
          <PositionCard
            key={`${p.asset}-${p.side}-${p.entryPrice}-${p.liqPrice}-${i}`}
            pos={p}
            markets={markets.data!}
            spot={spots.data![p.asset]}
            wallet={wallet}
            onRemove={removable ? () => setManual((m) => m.filter((_, j) => j !== i)) : undefined}
          />
        ))}
      </div>
    );
  }

  return (
    <div>
      <section
        className="relative grid items-center gap-x-12 gap-y-8 pb-7 pt-2 md:pt-6 min-[900px]:-mt-10 min-[900px]:h-[clamp(560px,72vh,820px)] min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] min-[900px]:py-0"
        data-testid="hero"
      >
        <div className="relative z-[2]">
          <h1 className="t-hero mb-4">Wicked out? Paid out.</h1>
          <p className="mb-3 text-[19px] text-bone" data-testid="payout-line">
            {INSTANT_PAYOUT ? "Cover pays to your wallet within a minute of the touch." : "Cover pays at expiry. Sell it any time before."}
          </p>
          <p className="mb-[22px] max-w-[46ch] text-[17px] text-mist">
            Backstop is liquidation insurance for perp positions. Choose how much collateral to cover and pay a premium. If the Pyth price touches your cover
            line before expiry, every cover token pays 1 USDC{INSTANT_PAYOUT ? "" : " at expiry"}.
          </p>
          <ul className="flex flex-wrap gap-x-[22px] gap-y-2 text-sm text-bone">
            {["No claim forms", "Resolved by Pyth, not people", "Sell your cover any time"].map((f) => (
              <li key={f} className="flex items-center gap-2">
                <span className="h-0.5 w-3.5 bg-brass" aria-hidden />
                {f}
              </li>
            ))}
          </ul>
        </div>
        <CatchHero />
      </section>

      <OpeningNumber />
      <CoverPrices />

      <div className="mb-5 mt-14 inline-flex gap-[22px] border-b border-seam" role="tablist" aria-label="Position source">
        {tabBtn("wallet", "Connected wallet")}
        {tabBtn("paste", "Paste a wallet")}
        {tabBtn("manual", "Enter manually")}
      </div>

      {loadError && <div className="mb-4"><ErrorNote message={loadError} /></div>}

      {tab === "wallet" && (
        <section aria-label="Connected wallet positions">
          {!account.address ? (
            <div className="card-pad flex flex-col items-start gap-4" data-testid="wallet-empty">
              <EmptyMark />
              <p className="max-w-[62ch] text-mist">Connect a wallet to read its open Jupiter Perps positions, or paste any wallet address.</p>
              <button className="btn-primary" onClick={account.connect}>Connect wallet</button>
            </div>
          ) : walletPositions.loading && !walletPositions.data ? (
            <Skeleton className="h-[420px]" />
          ) : walletPositions.error ? (
            <ErrorNote message={walletPositions.error} />
          ) : (walletPositions.data ?? []).length === 0 ? (
            <EmptyPositions onManual={() => setTab("manual")} />
          ) : (
            cards(walletPositions.data!, false, account.address ?? undefined)
          )}
        </section>
      )}

      {tab === "paste" && (
        <section aria-label="Paste a wallet" className="space-y-4">
          <div className="card-pad space-y-3">
            <label className="label" htmlFor="paste-address">Any Solana wallet address</label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="paste-address"
                className="input"
                placeholder="Paste a wallet address to read its Jupiter Perps positions"
                value={pasteInput}
                onChange={(e) => setPasteInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && loadPasted()}
                spellCheck={false}
                data-testid="paste-input"
              />
              <button className="btn-primary shrink-0" onClick={() => loadPasted()} disabled={pasteBusy || !pasteInput.trim()} data-testid="paste-load">
                {pasteBusy && <Spinner />} Load positions
              </button>
            </div>
            <p className="t-fine">
              Read only. No signature needed.{" "}
              <button className="text-mist underline decoration-seam2 underline-offset-4 hover:text-bone" onClick={() => setPasteInput(DEMO_WALLET)}>
                Use the sample wallet
              </button>
            </p>
            {pasteError && <ErrorNote message={pasteError} />}
          </div>
          {pasted && (pasted.positions.length === 0 ? <EmptyPositions onManual={() => setTab("manual")} address={pasted.address} /> : cards(pasted.positions, false, pasted.address))}
        </section>
      )}

      {tab === "manual" && (
        <section aria-label="Enter a position" className="space-y-4">
          <ManualForm onAdd={(p) => setManual((m) => [p, ...m])} spots={spots.data} />
          {manual.length > 0 && cards(manual, true)}
        </section>
      )}

      <ProofPanel />
      <WickReport />
      <HowItDiffers />
    </div>
  );
}

function EmptyPositions({ onManual, address }: { onManual: () => void; address?: string }) {
  return (
    <div className="card-pad flex flex-col items-start gap-4" data-testid="no-positions">
      <EmptyMark />
      <p className="text-mist">
        No open Jupiter Perps positions{address ? ` for ${shortAddr(address, 6)}` : " on this wallet"}.
      </p>
      <button className="btn-ghost" onClick={onManual}>
        Enter a position by hand
      </button>
    </div>
  );
}
