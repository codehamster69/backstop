"use client";

import { useState } from "react";
import { EpochRing } from "@/components/EpochRing";
import { Sparkline } from "@/components/Sparkline";
import { useApp } from "@/components/Providers";
import { ConnectPrompt, ErrorNote, PageTitle, Skeleton, Spinner, TxStatus } from "@/components/ui";
import { CLUSTER } from "@/lib/config";
import { num, usd } from "@/lib/format";
import { useAsync, useTx } from "@/lib/hooks";

function Figure({ label, value, sub, testId }: { label: string; value: React.ReactNode; sub?: React.ReactNode; testId?: string }) {
  return (
    <div className="min-w-0 border-t border-seam py-3 first:border-t-0 first:pt-0 sm:border-t-0 sm:border-l sm:py-0 sm:pl-6 sm:first:border-l-0 sm:first:pl-0">
      <div className="t-label">{label}</div>
      <div className="t-figure num mt-1.5" data-testid={testId}>
        {value}
      </div>
      {sub && <div className="num mt-1 text-[13px] text-mist">{sub}</div>}
    </div>
  );
}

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
        sub="The vault funds the pool behind every cover line and earns the swap fees. Deposits open between epochs, and underwriters lose money when lines are touched."
      />
      {vault.error && <ErrorNote message={vault.error} onRetry={undefined} />}
      {!v ? (
        <Skeleton className="h-16" />
      ) : (
        <div className="space-y-6">
          <div className="card-pad flex flex-col gap-6 md:flex-row md:items-center md:gap-10">
            <EpochRing state={v.state} epoch={v.epoch} />
            <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-3 sm:gap-0">
              <Figure label="Vault value" value={usd(v.tvlUsd, 0)} testId="vault-tvl" />
              <Figure label="Share price" value={`${v.sharePrice.toFixed(4)} ${token}`} testId="vault-share-price" />
              <Figure label="Your shares" value={num(v.userShares)} sub={`Worth ${usd(v.userShares * v.sharePrice)}`} testId="vault-user-shares" />
              <p className="border-t border-seam pt-3 text-[14.5px] text-mist sm:col-span-3 sm:mt-5">
                {open ? "Deposits and withdrawals are open." : `${v.activeAllocations} markets funded. Locked until they settle.`}
              </p>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
            <div className="space-y-6">
              {v.epochHistory && v.epochHistory.length > 0 && (
                <div className="card-pad">
                  <div className="flex items-baseline justify-between gap-3">
                    <h2 className="t-h3">Share price by epoch</h2>
                    <span className="t-fine">Simulated history</span>
                  </div>
                  <div className="mt-4">
                    <Sparkline returnsPct={v.epochHistory.map((e) => e.returnPct)} current={v.sharePrice} />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
                    {v.epochHistory.map((e) => (
                      <div key={e.epoch} className="num text-[13px]">
                        <span className="text-fog">Epoch {e.epoch}</span>
                        <span className={`ml-2 font-medium ${e.returnPct >= 0 ? "text-tide" : "text-flare"}`}>
                          {e.returnPct >= 0 ? "+" : ""}
                          {e.returnPct.toFixed(1)}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="card-pad">
                <h2 className="t-h3 mb-2">What you are signing up for</h2>
                <p className="max-w-[62ch] leading-relaxed text-mist">
                  Deposits open between epochs: when an epoch starts, the keeper allocates the vault into live markets and the vault locks until they all
                  settle. If a cover line is touched, the cover side wins and underwriters lose that pool&apos;s value, so returns are lumpy and a bad epoch
                  can be negative. Fees from every swap are swept back into the vault and raise the share price.
                </p>
              </div>
            </div>

            <div className="card-pad space-y-4 self-start" data-testid="vault-panel">
              <div className="flex gap-6 border-b border-seam" role="tablist">
                {(["deposit", "withdraw"] as const).map((m) => (
                  <button
                    key={m}
                    role="tab"
                    aria-selected={mode === m}
                    data-testid={`vault-${m}`}
                    className="nav-link capitalize"
                    aria-current={mode === m ? "page" : undefined}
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
                  {!open && (
                    <p className="rounded-ctl border border-seam2 px-3 py-2 text-[14px] text-mist">
                      An epoch is live. Deposits and withdrawals reopen when all funded markets settle.
                    </p>
                  )}
                  <div>
                    <div className="flex items-baseline justify-between">
                      <label className="label" htmlFor="vault-amount">
                        {mode === "deposit" ? `Amount (${token})` : "Shares to burn"}
                      </label>
                      <button className="num text-[13px] text-mist underline-offset-[3px] hover:text-bone hover:underline" onClick={() => setAmount(String(maxFor))}>
                        Max {num(maxFor)}
                      </button>
                    </div>
                    <input
                      id="vault-amount"
                      data-testid="vault-amount"
                      className="input num mt-1"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={amount}
                      onChange={(e) => {
                        setAmount(e.target.value);
                        tx.reset();
                      }}
                    />
                  </div>
                  <p className="t-deal min-h-[2.5em]">
                    {valid &&
                      (mode === "deposit" ? (
                        <>
                          Deposit <b className="num font-normal text-bone">{num(n)}</b> {token} for about{" "}
                          <b className="num font-normal text-bone">{num(n / v.sharePrice)}</b> shares.
                        </>
                      ) : (
                        <>
                          Burn <b className="num font-normal text-bone">{num(n)}</b> shares for about{" "}
                          <b className="num font-normal text-bone">{usd(n * v.sharePrice)}</b>.
                        </>
                      ))}
                  </p>
                  {tooMuch && <ErrorNote message={mode === "deposit" ? "More than your wallet balance. Enter a smaller amount." : "More than the shares you hold. Enter a smaller amount."} />}
                  <button
                    className="btn-primary btn-lg"
                    disabled={!open || !valid || tooMuch || tx.state.status === "pending"}
                    onClick={submit}
                    data-testid="vault-submit"
                  >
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
