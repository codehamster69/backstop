"use client";

import { useState } from "react";
import { Sparkline } from "@/components/Sparkline";
import { useApp } from "@/components/Providers";
import { ConnectPrompt, ErrorNote, PageTitle, Skeleton, Spinner, Stat, TxStatus } from "@/components/ui";
import { CLUSTER } from "@/lib/config";
import { num, usd } from "@/lib/format";
import { useAsync, useTx } from "@/lib/hooks";

export default function UnderwritePage() {
  const { account, data } = useApp();
  const [mode, setMode] = useState<"deposit" | "withdraw">("deposit");
  const [amount, setAmount] = useState("");
  const tx = useTx();
  const vault = useAsync(() => data.fetchVault(), [data, account.address]);
  const balance = useAsync(async () => (account.address ? data.getUsdcBalance(account.address) : 0), [data, account.address]);

  const v = vault.data;
  const n = Number(amount);
  const valid = Number.isFinite(n) && n > 0;
  const open = v?.state === "open";
  const token = CLUSTER === "devnet" ? "mUSDC" : "USDC";
  const maxFor = mode === "deposit" ? (balance.data ?? 0) : (v?.userShares ?? 0);
  const tooMuch = valid && n > maxFor + 1e-9;

  async function submit() {
    if (!account.address) return account.connect();
    if (mode === "deposit") await tx.run(() => data.vaultDeposit(n));
    else await tx.run(() => data.vaultWithdraw(n));
    setAmount("");
  }

  return (
    <div>
      <PageTitle
        title="Underwrite"
        sub="The vault funds the pm-AMM pools behind every cover. Deposits and withdrawals open between epochs. Underwriters lose money when barriers are touched and earn the creator fees on every swap."
      />
      {vault.error && <ErrorNote message={vault.error} onRetry={undefined} />}
      {!v ? (
        <Skeleton className="h-72" />
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Total value locked" value={usd(v.tvlUsd, 0)} testId="vault-tvl" />
            <Stat label="Share price" value={`${v.sharePrice.toFixed(4)} ${token}`} testId="vault-share-price" />
            <Stat
              label="Epoch"
              value={
                <span className="flex items-center gap-2">
                  #{v.epoch}
                  <span className={`chip ${open ? "border-mint/40 bg-mint/10 text-mint" : "border-amber/40 bg-amber/10 text-amber"}`} data-testid="epoch-state">
                    {open ? "Open" : "Live"}
                  </span>
                </span>
              }
              sub={open ? "Deposits and withdrawals allowed" : `${v.activeAllocations} markets funded, locked until they settle`}
            />
            <Stat
              label="Your shares"
              value={num(v.userShares)}
              sub={`≈ ${usd(v.userShares * v.sharePrice)}`}
              testId="vault-user-shares"
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
            <div className="space-y-4">
              {v.epochHistory && v.epochHistory.length > 0 && (
                <div className="card-pad">
                  <div className="flex items-baseline justify-between">
                    <h2 className="text-sm font-semibold">Share price by epoch</h2>
                    <span className="text-xs text-faint">simulated history</span>
                  </div>
                  <div className="mt-3">
                    <Sparkline returnsPct={v.epochHistory.map((e) => e.returnPct)} current={v.sharePrice} />
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
                    {v.epochHistory.map((e) => (
                      <div key={e.epoch} className="rounded-lg border border-line bg-bg/60 px-2 py-1.5 text-center">
                        <div className="text-[10px] text-faint">Epoch {e.epoch}</div>
                        <div className={`num text-sm font-semibold ${e.returnPct >= 0 ? "text-mint" : "text-coral"}`}>
                          {e.returnPct >= 0 ? "+" : ""}
                          {e.returnPct.toFixed(1)}%
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="card-pad text-sm leading-relaxed text-dim">
                <h2 className="mb-2 text-sm font-semibold text-ink">What you are signing up for</h2>
                Deposits open between epochs: when an epoch starts, the keeper allocates the vault into live markets and the vault locks until they all settle. If
                a barrier is touched, the YES side wins and underwriters lose that pool&apos;s value, so returns are lumpy and a bad epoch can be negative. Fees
                from every swap are swept back into the vault and raise the share price.
              </div>
            </div>

            <div className="card-pad space-y-4" data-testid="vault-panel">
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-bg p-1" role="tablist">
                {(["deposit", "withdraw"] as const).map((m) => (
                  <button
                    key={m}
                    role="tab"
                    aria-selected={mode === m}
                    data-testid={`vault-${m}`}
                    className={`rounded-md py-1.5 text-sm font-semibold capitalize ${mode === m ? "bg-raised text-ink" : "text-dim"}`}
                    onClick={() => {
                      setMode(m);
                      setAmount("");
                      tx.reset();
                    }}
                  >
                    {m}
                  </button>
                ))}
              </div>
              {!account.address ? (
                <ConnectPrompt message="Connect a wallet to deposit or withdraw." />
              ) : (
                <>
                  {!open && <ErrorNote message="An epoch is live. Deposits and withdrawals reopen when all funded markets settle." />}
                  <div>
                    <div className="flex items-baseline justify-between">
                      <label className="label" htmlFor="vault-amount">
                        {mode === "deposit" ? `Amount (${token})` : "Shares to burn"}
                      </label>
                      <button className="text-xs text-sky hover:underline" onClick={() => setAmount(String(maxFor))}>
                        Max {num(maxFor)}
                      </button>
                    </div>
                    <input
                      id="vault-amount"
                      data-testid="vault-amount"
                      className="input mt-1"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={amount}
                      onChange={(e) => {
                        setAmount(e.target.value);
                        tx.reset();
                      }}
                    />
                  </div>
                  <div className="num text-xs text-dim">
                    {valid &&
                      (mode === "deposit"
                        ? `You receive ≈ ${num(n / v.sharePrice)} shares`
                        : `You receive ≈ ${usd(n * v.sharePrice)}`)}
                  </div>
                  {tooMuch && <ErrorNote message={mode === "deposit" ? "More than your wallet balance." : "More than the shares you hold."} />}
                  <button className="btn-primary w-full" disabled={!open || !valid || tooMuch || tx.state.status === "pending"} onClick={submit} data-testid="vault-submit">
                    {tx.state.status === "pending" && <Spinner />}
                    {mode === "deposit" ? "Deposit" : "Withdraw"}
                  </button>
                  <TxStatus state={tx.state} successLabel={mode === "deposit" ? "Deposit confirmed" : "Withdrawal confirmed"} onDismiss={tx.reset} />
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
