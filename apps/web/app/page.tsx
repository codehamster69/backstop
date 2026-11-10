"use client";

import { useState } from "react";
import { PublicKey } from "@solana/web3.js";
import type { PerpPosition } from "@backstop/core";
import { ManualForm } from "@/components/ManualForm";
import { PositionCard } from "@/components/PositionCard";
import { useApp } from "@/components/Providers";
import { ErrorNote, PageTitle, Skeleton, Spinner } from "@/components/ui";
import { DEMO_WALLET } from "@/lib/constants";
import { messageOf, useAsync } from "@/lib/hooks";
import { shortAddr } from "@/lib/format";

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
  );

  async function loadPasted() {
    const a = pasteInput.trim();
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
      className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition ${tab === t ? "bg-raised text-ink" : "text-dim hover:text-ink"}`}
      data-testid={`tab-${t}`}
    >
      {label}
    </button>
  );

  function cards(list: PerpPosition[], removable?: boolean) {
    if (!ready) return <Skeleton className="h-64" />;
    return (
      <div className="space-y-4">
        {list.map((p, i) => (
          <PositionCard
            key={`${p.asset}-${p.side}-${p.entryPrice}-${p.liqPrice}-${i}`}
            pos={p}
            markets={markets.data!}
            spot={spots.data![p.asset]}
            onRemove={removable ? () => setManual((m) => m.filter((_, j) => j !== i)) : undefined}
          />
        ))}
      </div>
    );
  }

  return (
    <div>
      <section className="mb-8 max-w-3xl">
        <p className="label text-mint">Liquidation insurance</p>
        <h1 className="mt-2 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
          If your perp gets liquidated, <span className="text-mint">Backstop pays.</span>
        </h1>
        <p className="mt-3 text-dim">
          Cover is a YES token in a Pyth-resolved touch market. If the price touches the barrier before your liquidation price, it pays 1 USDC per token. No
          claims process, no human in the loop.
        </p>
      </section>

      <div className="mb-4 inline-flex gap-1 rounded-lg border border-line bg-panel p-1" role="tablist" aria-label="Position source">
        {tabBtn("wallet", "Connected wallet")}
        {tabBtn("paste", "Paste a wallet")}
        {tabBtn("manual", "Enter manually")}
      </div>

      {loadError && <div className="mb-4"><ErrorNote message={loadError} /></div>}

      {tab === "wallet" && (
        <section aria-label="Connected wallet positions">
          {!account.address ? (
            <div className="card-pad flex flex-col items-start gap-3" data-testid="wallet-empty">
              <p className="text-sm text-dim">Connect a wallet to read its open Jupiter Perps positions, or use one of the other tabs.</p>
              <button className="btn-primary" onClick={account.connect}>Connect wallet</button>
            </div>
          ) : walletPositions.loading && !walletPositions.data ? (
            <Skeleton className="h-64" />
          ) : walletPositions.error ? (
            <ErrorNote message={walletPositions.error} />
          ) : (walletPositions.data ?? []).length === 0 ? (
            <EmptyPositions onManual={() => setTab("manual")} />
          ) : (
            cards(walletPositions.data!)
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
              <button className="btn-primary shrink-0" onClick={loadPasted} disabled={pasteBusy || !pasteInput.trim()} data-testid="paste-load">
                {pasteBusy && <Spinner />} Load positions
              </button>
            </div>
            <p className="text-xs text-faint">
              Read only, no signature needed. Try the sample:{" "}
              <button className="font-mono text-sky hover:underline" onClick={() => setPasteInput(DEMO_WALLET)}>
                {shortAddr(DEMO_WALLET, 6)}
              </button>
            </p>
            {pasteError && <ErrorNote message={pasteError} />}
          </div>
          {pasted && (pasted.positions.length === 0 ? <EmptyPositions onManual={() => setTab("manual")} address={pasted.address} /> : cards(pasted.positions))}
        </section>
      )}

      {tab === "manual" && (
        <section aria-label="Enter a position" className="space-y-4">
          <ManualForm onAdd={(p) => setManual((m) => [p, ...m])} />
          {manual.length > 0 && cards(manual, true)}
        </section>
      )}
    </div>
  );
}

function EmptyPositions({ onManual, address }: { onManual: () => void; address?: string }) {
  return (
    <div className="card-pad text-center" data-testid="no-positions">
      <p className="text-sm text-dim">
        No open Jupiter Perps positions{address ? ` for ${shortAddr(address, 6)}` : " on this wallet"}.
      </p>
      <button className="btn-ghost mt-3" onClick={onManual}>
        Enter a position by hand
      </button>
    </div>
  );
}
