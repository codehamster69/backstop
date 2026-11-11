"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { Asset } from "@backstop/core";
import { CLUSTER, explorerTxUrl } from "@/lib/config";
import { STATUS_LABEL, type MarketStatus } from "@/lib/format";
import type { TxState } from "@/lib/hooks";
import { EmptyMark } from "./EmptyMark";
import { useApp } from "./Providers";

export function Spinner({ className = "" }: { className?: string }) {
  return <span className={`line-loader ${className}`} aria-hidden />;
}

/** Thin loader on the bottom edge of a button (the button is position: relative). Inherits the text colour. */
export function LineLoader({ className = "" }: { className?: string }) {
  return <span className={`line-loader-edge ${className}`} aria-hidden />;
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skel ${className}`} aria-hidden />;
}

export function AssetIcon({ asset, size = 28 }: { asset: Asset; size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full border border-seam2 bg-deep font-semibold text-bone"
      style={{ width: size, height: size, fontSize: 11 }}
      aria-hidden
    >
      {asset}
    </span>
  );
}

const STATUS_STYLE: Record<MarketStatus, string> = {
  active: "",
  touched: "tag-brass",
  "resolved-yes": "tag-brass",
  "resolved-no": "tag-quiet",
  awaiting: "tag-quiet",
};

export function StatusChip({ status }: { status: MarketStatus }) {
  const dot = status === "active" || status === "touched";
  return (
    <span className={`chip ${STATUS_STYLE[status]}`} data-testid="status-chip">
      {dot && <i />}
      {STATUS_LABEL[status]}
    </span>
  );
}

export function DirectionChip({ direction }: { direction: "down" | "up" }) {
  return <span className="chip">{direction === "down" ? "Down" : "Up"}</span>;
}

export function KV({ k, v, testId, hint }: { k: string; v: ReactNode; testId?: string; hint?: string }) {
  return (
    <div className="kv first:border-t">
      <span title={hint}>{k}</span>
      <b className="num text-right" data-testid={testId}>
        {v}
      </b>
    </div>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" data-testid="error-note" className="rounded-ctl border px-3 py-2 text-sm text-flare" style={{ borderColor: "rgba(255, 92, 74, 0.45)" }}>
      {message}
      {onRetry && (
        <button className="ml-3 underline underline-offset-[3px]" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

/** Pending / success (with explorer link) / error for one action. */
export function TxStatus({
  state,
  pendingLabel = "Waiting for confirmation",
  successLabel = "Transaction confirmed",
  after,
  onDismiss,
}: {
  state: TxState;
  pendingLabel?: string;
  successLabel?: string;
  after?: ReactNode;
  onDismiss?: () => void;
}) {
  if (state.status === "idle") return null;
  if (state.status === "pending") {
    return (
      <div role="status" data-testid="tx-pending" className="flex items-center gap-3 text-sm text-mist">
        <Spinner /> {pendingLabel}
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div data-testid="tx-error">
        <ErrorNote message={state.message} />
        {onDismiss && (
          <button className="mt-1 text-[13px] text-mist underline underline-offset-[3px]" onClick={onDismiss}>
            Dismiss
          </button>
        )}
      </div>
    );
  }
  return (
    <div
      role="status"
      data-testid="tx-success"
      className="rounded-paper bg-paper text-paperink [&_a]:underline [&_a]:underline-offset-[3px]"
      style={{ padding: "12px 14px", animation: "receipt 320ms var(--ease-out) both" }}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span className="font-semibold">{successLabel}</span>
        <ExplorerLink signature={state.signature} />
        {after}
      </div>
    </div>
  );
}

export function ExplorerLink({ signature }: { signature: string }) {
  const { account } = useApp();
  return (
    <a
      href={explorerTxUrl(signature)}
      target="_blank"
      rel="noreferrer"
      className="underline underline-offset-[3px]"
      data-testid="explorer-link"
      title={account.isDemo ? "Demo transaction: signature is simulated" : signature}
    >
      View on Explorer
    </a>
  );
}

export function Stamp({ children }: { children: ReactNode }) {
  return <span className="stamp">{children}</span>;
}

export function SlippageControl() {
  const { slippageBps, setSlippageBps } = useApp();
  const presets = [50, 100, 200];
  return (
    <div className="flex items-center gap-4 text-[13px] text-mist" data-testid="slippage-control">
      <span>Max slippage</span>
      {presets.map((p) => (
        <button
          key={p}
          type="button"
          onClick={() => setSlippageBps(p)}
          aria-pressed={slippageBps === p}
          className={`num border-b-2 py-0.5 transition-colors ${slippageBps === p ? "border-brass text-bone" : "border-transparent text-mist hover:text-bone"}`}
        >
          {(p / 100).toFixed(1)}%
        </button>
      ))}
    </div>
  );
}

/** `inset` drops the panel box, for use inside a panel that already has one. */
export function ConnectPrompt({ message, inset }: { message: string; inset?: boolean }) {
  const { account } = useApp();
  return (
    <div className={`${inset ? "" : "card-pad"} flex flex-col items-start gap-4`} data-testid="connect-prompt">
      <EmptyMark />
      <p className="max-w-[62ch] text-mist">{message}</p>
      <button className="btn-primary" onClick={account.connect}>
        {account.address ? "Connected" : "Connect wallet"}
      </button>
    </div>
  );
}

export function PageTitle({ title, sub, right }: { title: string; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="t-title">{title}</h1>
        {sub && <p className="mt-2 max-w-[62ch] text-mist">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-flex items-center gap-1.5 text-sm text-mist hover:text-bone">
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
        <path d="M7.5 2 3.5 6l4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {children}
    </Link>
  );
}

/** Shown next to every signing button on devnet. Wallets often sit on Mainnet and warn about a devnet transaction. */
export function DevnetWalletNote({ className = "" }: { className?: string }) {
  if (CLUSTER !== "devnet") return null;
  return (
    <p className={`t-fine ${className}`} data-testid="devnet-wallet-note">
      Backstop runs on Solana devnet with test money. Your wallet may say the transaction will fail or show Solana Mainnet, because it checks the wrong network. That warning is expected here and approving is safe: it only moves test tokens and the app sends it to devnet itself. Phantom and Solflare can switch to Devnet (Phantom: Settings, Developer Settings, Testnet Mode; Solflare: Settings, Network).
    </p>
  );
}
