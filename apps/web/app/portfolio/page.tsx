"use client";

import Link from "next/link";
import { useState } from "react";
import { marketName } from "@backstop/core";
import { useApp } from "@/components/Providers";
import { AssetIcon, ConnectPrompt, ErrorNote, PageTitle, Skeleton, Spinner, Stat, StatusChip, TxStatus } from "@/components/ui";
import { countdown, marketStatus, num, usd } from "@/lib/format";
import { useAsync, useNow, useTx } from "@/lib/hooks";

export default function PortfolioPage() {
  const { account, data } = useApp();
  const now = useNow(1000);
  const tx = useTx();
  const [claiming, setClaiming] = useState<string | null>(null);
  const covers = useAsync(async () => (account.address ? data.fetchCovers(account.address) : []), [data, account.address]);

  if (!account.address) {
    return (
      <div>
        <PageTitle title="Portfolio" />
        <ConnectPrompt message="Connect a wallet to see the covers you hold." />
      </div>
    );
  }

  const rows = covers.data ?? [];
  const live = rows.filter((r) => ["active", "touched"].includes(marketStatus(r.market, now)));
  const totalValue = rows.reduce((s, r) => s + r.valueUsd, 0);
  const claimable = rows
    .filter((r) => marketStatus(r.market, now) === "resolved-yes")
    .reduce((s, r) => s + r.tokens, 0);
  const atRisk = live.reduce((s, r) => s + r.tokens, 0);

  return (
    <div>
      <PageTitle title="Portfolio" sub="Covers you hold. Each token pays 1 USDC if its market resolves YES." />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Covers held" value={rows.length} testId="stat-count" />
        <Stat label="Current value" value={usd(totalValue)} testId="stat-value" />
        <Stat label="Protected if touched" value={usd(atRisk)} sub="active and touched covers" tone="mint" />
        <Stat label="Ready to claim" value={usd(claimable)} tone={claimable > 0 ? "mint" : undefined} testId="stat-claimable" />
      </div>

      <div className="mb-4 space-y-2">
        <TxStatus state={tx.state} pendingLabel="Claiming winnings…" successLabel="Winnings claimed" onDismiss={tx.reset} />
      </div>

      {covers.error && <ErrorNote message={covers.error} />}
      {covers.loading && !covers.data ? (
        <Skeleton className="h-64" />
      ) : rows.length === 0 ? (
        <div className="card-pad py-12 text-center" data-testid="portfolio-empty">
          <p className="text-sm text-dim">You hold no covers yet.</p>
          <Link href="/" className="btn-primary mt-4">
            Protect a position
          </Link>
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[760px]" data-testid="portfolio-table">
            <thead className="border-b border-line">
              <tr>
                <th className="th">Cover</th>
                <th className="th text-right">Tokens</th>
                <th className="th text-right">Current value</th>
                <th className="th">Status</th>
                <th className="th text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/60">
              {rows.map(({ market, tokens, valueUsd }) => {
                const st = marketStatus(market, now);
                return (
                  <tr key={market.address} data-testid="cover-row">
                    <td className="td">
                      <Link href={`/markets/${market.address}`} className="flex items-center gap-2.5 hover:underline">
                        <AssetIcon asset={market.asset} size={24} />
                        <span className="num">{marketName(market.asset, market.direction, market.barrier, market.endTs)}</span>
                      </Link>
                    </td>
                    <td className="td num text-right">{num(tokens)}</td>
                    <td className="td num text-right">{usd(valueUsd)}</td>
                    <td className="td">
                      <div className="flex flex-col items-start gap-1">
                        <StatusChip status={st} />
                        {st === "active" && <span className="text-xs text-faint">expires in {countdown(market.endTs, now)}</span>}
                        {st === "touched" && <span className="text-xs text-faint">pays at expiry</span>}
                      </div>
                    </td>
                    <td className="td text-right">
                      {st === "resolved-yes" ? (
                        <button
                          className="btn-primary !py-1.5"
                          disabled={tx.state.status === "pending"}
                          data-testid="claim-button"
                          onClick={async () => {
                            setClaiming(market.address);
                            await tx.run(() => data.claim(market));
                            setClaiming(null);
                          }}
                        >
                          {claiming === market.address && <Spinner />} Claim {usd(tokens)}
                        </button>
                      ) : st === "resolved-no" ? (
                        <span className="text-xs text-faint">Expired, nothing to claim</span>
                      ) : st === "awaiting" ? (
                        <span className="text-xs text-faint">Awaiting resolution</span>
                      ) : (
                        <Link href={`/markets/${market.address}`} className="btn-ghost !py-1.5">
                          Sell
                        </Link>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
