"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { Asset } from "@backstop/core";
import { explorerTxUrl } from "@/lib/config";
import { STATUS_LABEL, type MarketStatus } from "@/lib/format";
import type { TxState } from "@/lib/hooks";
import { useApp } from "./Providers";

export function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" opacity="0.25" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-raised ${className}`} />;
}

const ASSET_STYLE: Record<Asset, string> = {
  SOL: "from-[#9945ff] to-[#14f195]",
  BTC: "from-[#f7931a] to-[#ffc46b]",
  ETH: "from-[#627eea] to-[#a3b6ff]",
};

export function AssetIcon({ asset, size = 28 }: { asset: Asset; size?: number }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br text-[10px] font-bold text-black/80 ${ASSET_STYLE[asset]}`}
      style={{ width: size, height: size }}
      aria-hidden
    >
      {asset}
    </span>
  );
}

const STATUS_STYLE: Record<MarketStatus, string> = {
  active: "border-sky/40 bg-sky/10 text-sky",
  touched: "border-amber/40 bg-amber/10 text-amber",
  "resolved-yes": "border-mint/40 bg-mint/10 text-mint",
  "resolved-no": "border-line bg-raised text-dim",
  awaiting: "border-amber/40 bg-amber/10 text-amber",
};

export function StatusChip({ status }: { status: MarketStatus }) {
  return (
    <span className={`chip ${STATUS_STYLE[status]}`} data-testid="status-chip">
      {STATUS_LABEL[status]}
    </span>
  );
}

export function DirectionChip({ direction }: { direction: "down" | "up" }) {
  return (
    <span className={`chip ${direction === "down" ? "border-coral/40 text-coral" : "border-mint/40 text-mint"}`}>
      {direction === "down" ? "▼ Down" : "▲ Up"}
    </span>
  );
}

export function Stat({
  label,
  value,
  sub,
  tone,
  testId,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "mint" | "coral" | "amber";
  testId?: string;
}) {
  const color = tone === "mint" ? "text-mint" : tone === "coral" ? "text-coral" : tone === "amber" ? "text-amber" : "text-ink";
  return (
    <div className="card-pad !p-4">
      <div className="label">{label}</div>
      <div className={`num mt-1.5 text-xl font-semibold ${color}`} data-testid={testId}>
        {value}
      </div>
      {sub && <div className="mt-1 text-xs text-dim">{sub}</div>}
    </div>
  );
}

export function KV({ k, v, testId, hint }: { k: string; v: ReactNode; testId?: string; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-1.5 text-sm">
      <span className="text-dim" title={hint}>
        {k}
      </span>
      <span className="num text-right text-ink" data-testid={testId}>
        {v}
      </span>
    </div>
  );
}

export function ErrorNote({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" data-testid="error-note" className="rounded-lg border border-coral/40 bg-coral/10 px-3 py-2 text-sm text-coral">
      {message}
      {onRetry && (
        <button className="ml-3 underline" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

/** Pending / success (with explorer link) / error for one action. */
export function TxStatus({
  state,
  pendingLabel = "Waiting for confirmation…",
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
      <div role="status" data-testid="tx-pending" className="flex items-center gap-2 rounded-lg border border-line bg-raised px-3 py-2 text-sm text-dim">
        <Spinner /> {pendingLabel}
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div data-testid="tx-error">
        <ErrorNote message={state.message} />
        {onDismiss && (
          <button className="mt-1 text-xs text-dim underline" onClick={onDismiss}>
            Dismiss
          </button>
        )}
      </div>
    );
  }
  return (
    <div role="status" data-testid="tx-success" className="rounded-lg border border-mint/40 bg-mint/10 px-3 py-2 text-sm text-mint">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-semibold">✓ {successLabel}</span>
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
      className="underline decoration-mint/50 underline-offset-2 hover:decoration-mint"
      data-testid="explorer-link"
      title={account.isDemo ? "Demo transaction: signature is simulated" : signature}
    >
      View on Explorer ↗
    </a>
  );
}

export function SlippageControl() {
  const { slippageBps, setSlippageBps } = useApp();
  const presets = [50, 100, 200];
  return (
    <div className="flex items-center gap-2 text-xs text-dim" data-testid="slippage-control">
      <span>Max slippage</span>
      {presets.map((p) => (
        <button
          key={p}
          type="button"
          onClick={() => setSlippageBps(p)}
          aria-pressed={slippageBps === p}
          className={`rounded-md border px-2 py-0.5 font-mono ${slippageBps === p ? "border-mint/60 bg-mint/10 text-mint" : "border-line hover:border-faint"}`}
        >
          {(p / 100).toFixed(1)}%
        </button>
      ))}
    </div>
  );
}

export function ConnectPrompt({ message }: { message: string }) {
  const { account } = useApp();
  return (
    <div className="card-pad flex flex-col items-center gap-3 py-12 text-center" data-testid="connect-prompt">
      <p className="max-w-sm text-sm text-dim">{message}</p>
      <button className="btn-primary" onClick={account.connect}>
        {account.address ? "Connected" : "Connect wallet"}
      </button>
    </div>
  );
}

export function PageTitle({ title, sub, right }: { title: string; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {sub && <p className="mt-1 max-w-2xl text-sm text-dim">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="text-sm text-dim hover:text-ink">
      ← {children}
    </Link>
  );
}
