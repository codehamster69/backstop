"use client";

import { useState } from "react";
import { EpochRing } from "@/components/EpochRing";
import { Sparkline } from "@/components/Sparkline";
import { RollingNumber } from "@/components/brand/RollingNumber";
import { StatsStrip } from "@/components/StatsStrip";
import { useApp } from "@/components/Providers";
import { ConnectPrompt, DevnetWalletNote, ErrorNote, PageTitle, Skeleton, TxStatus } from "@/components/ui";
import { TxButton } from "@/components/TxButton";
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
    <div className="page">
      <PageTitle
        title="Underwrite"
        sub="The vault funds the pool behind every cover line and earns the swap fees. Deposits open between epochs, and underwriters lose money when lines are touched."
      />
      {vault.error && <ErrorNote message={vault.error} />}
      {!v ? (
        !vault.error && <Skeleton className="h-[188px]" />
      ) : (
        <div className="space-y-6">
          <div className="card-pad flex flex-col gap-6 md:flex-row md:items-center md:gap-10">
            <EpochRing state={v.state} epoch={v.epoch} progress={v.epochProgress} />
            <div className="min-w-0 flex-1">
              <StatsStrip
                items={[
                  { label: "Vault value", value: usd(v.tvlUsd, 0), count: { value: v.tvlUsd, format: (n) => usd(n, 0) }, testId: "vault-tvl" },
                  { label: "Share price", value: v.sharePrice.toFixed(4), count: { value: v.sharePrice, format: (n) => n.toFixed(4) }, sub: `${token} per share`, testId: "vault-share-price" },
                  { label: "Your shares", value: num(v.userShares), count: { value: v.userShares, format: num, roll: true }, sub: <>Worth <RollingNumber value={v.userShares * v.sharePrice} format={usd} /></>, testId: "vault-user-shares" },
                ]}
              />
              {v.payoutReserveUsd !== undefined && (
                <StatsStrip
                  items={[
                    { label: "Payout reserve", value: usd(v.payoutReserveUsd, 0), count: { value: v.payoutReserveUsd, format: (n) => usd(n, 0) }, sub: "liquid, pays touched covers", testId: "vault-reserve" },
                    { label: "Payouts outstanding", value: usd(v.payoutsOutstandingUsd ?? 0, 0), count: { value: v.payoutsOutstandingUsd ?? 0, format: (n) => usd(n, 0) }, sub: "paid out, collected at expiry", testId: "vault-outstanding" },
                    { label: "Deposit cap", value: v.depositCapUsd ? usd(v.depositCapUsd, 0) : "None", sub: v.depositCapUsd ? `${usd(Math.max(0, v.depositCapUsd - v.tvlUsd), 0)} of room left` : "no limit set", testId: "vault-cap" },
                  ]}
                />
              )}
              <p className="mt-5 border-t border-seam pt-3 text-[14.5px] text-mist">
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
                    <Sparkline returnsPct={v.epochHistory.map((e) => e.returnPct)} epochs={v.epochHistory.map((e) => e.epoch)} current={v.sharePrice} />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
                    {v.epochHistory.map((e) => (
                      <div key={e.epoch} className="num text-[13px]">
                        <span className="text-fog">Epoch {e.epoch}</span>
                        <span className={`ml-2 font-medium ${e.returnPct >= 0 ? "text-tide" : "text-bone"}`}>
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
                <ConnectPrompt inset message="Connect a wallet to deposit or withdraw." />
              ) : (
                <>
                  {!open && (
                    <p className="text-[14px] text-mist">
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
                  <TxButton
                    className="btn-primary btn-lg"
                    status={tx.state.status}
                    idle={`${mode === "deposit" ? "Deposit" : "Withdraw"}${valid && !tooMuch ? ` ${num(n)} ${mode === "deposit" ? token : "shares"}` : ""}`}
                    disabled={!open || !valid || tooMuch || tx.state.status === "pending"}
                    onClick={submit}
                    data-testid="vault-submit"
                  />
                  <DevnetWalletNote />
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
