"use client";

// Proof of funding, all read from chain through the data layer (usage and resolve transactions through /api/proof).
import type { TouchMarketView } from "@backstop/core";
import { useApp } from "@/components/Providers";
import { Skeleton } from "@/components/ui";
import { CLUSTER, DATA_MODE, explorerAddressUrl, explorerTxUrl } from "@/lib/config";
import { dateTime, num, price, shortAddr, usd } from "@/lib/format";
import { useAsync } from "@/lib/hooks";
import type { ProofUsage } from "@/lib/data";

const SIZES = [100, 500, 1000] as const;

function Cell({ label, value, sub, testId }: { label: string; value: React.ReactNode; sub?: React.ReactNode; testId?: string }) {
  return (
    <div className="min-w-0">
      <div className="t-label">{label}</div>
      <div className="t-figure num mt-1.5 text-bone" data-testid={testId}>{value}</div>
      {sub && <div className="num mt-1 text-[13px] text-mist">{sub}</div>}
    </div>
  );
}

function Link({ href, children }: { href: string; children: React.ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-[3px]">{children}</a>;
}

interface DepthRow {
  market: TouchMarketView;
  fillable: number;
  quotes: (number | null)[];
}

export function ClusterBadge() {
  const mainnet = CLUSTER === "mainnet-beta";
  return (
    <span className="stamp" data-testid="cluster-badge">{mainnet ? "mainnet" : "devnet, test money"}</span>
  );
}

export function ProofPanel() {
  const { data } = useApp();
  const vault = useAsync(() => data.fetchVault(), [data]);
  const markets = useAsync(() => data.fetchTouchMarkets(), [data]);
  const usage = useAsync<ProofUsage>(() => data.getUsage(), [data], { poll: false });
  const depth = useAsync(
    async (): Promise<DepthRow[]> => {
      const live = (await data.fetchTouchMarkets({ activeOnly: true })).filter((m) => m.asset === "SOL" && m.endTs - Date.now() / 1000 > 3600);
      const soonest = live.length ? Math.min(...live.map((m) => m.endTs)) : 0;
      const lines = live.filter((m) => m.endTs === soonest).sort((a, b) => b.barrier - a.barrier).slice(0, 6);
      return Promise.all(
        lines.map(async (market) => {
          const fillable = await data.maxCover(market, 100_000).catch(() => 0);
          const quotes = await Promise.all(
            SIZES.map((s) => (fillable >= s ? data.quoteCover(market, s).then((q) => q.premiumUsd).catch(() => null) : Promise.resolve(null))),
          );
          return { market, fillable, quotes };
        }),
      );
    },
    [data],
    { poll: false },
  );

  const resolved = (markets.data ?? []).filter((m) => m.resolved).sort((a, b) => b.endTs - a.endTs);
  const touchedCount = resolved.filter((m) => m.touched).length;
  const v = vault.data;
  const u = usage.data;

  return (
    <section aria-label="Proof of funding" className="mt-14" data-testid="proof-panel">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <h2 className="t-title">Proof, read from the chain</h2>
        <ClusterBadge />
      </div>

      <div className="card-pad grid gap-6 sm:grid-cols-2 lg:grid-cols-4" data-testid="proof-vault">
        {v ? (
          <>
            <Cell label="Vault size" value={usd(v.tvlUsd, 0)} sub={v.vaultAddress ? <Link href={explorerAddressUrl(v.vaultAddress)}>{shortAddr(v.vaultAddress, 5)}</Link> : undefined} testId="proof-tvl" />
            <Cell
              label="Payout reserve"
              value={v.payoutReserveUsd !== undefined ? usd(v.payoutReserveUsd, 0) : "–"}
              sub={v.payoutReserveUsd !== undefined ? "held back to pay touches" : "none held yet: the vault funds market liquidity"}
            />
            <Cell label="Share price" value={usd(v.sharePrice, 4)} sub={`${v.sharePrice >= 1 ? "+" : ""}${((v.sharePrice - 1) * 100).toFixed(2)}% since start`} />
            <Cell label="Vault state" value={v.state === "live" ? "Live" : "Open"} sub={`epoch ${v.epoch}`} />
          </>
        ) : (
          <Skeleton className="h-[72px] sm:col-span-4" />
        )}
      </div>

      <h3 className="t-h3 mb-1 mt-10">Depth: what can be bought right now</h3>
      <p className="t-fine mb-3">SOL lines for the next expiry. Fillable is the most cover a line can sell; the other columns are the premium to buy that much cover today.</p>
      <div className="card overflow-x-auto" data-testid="proof-depth">
        {!depth.data ? (
          <Skeleton className="h-[120px]" />
        ) : depth.data.length === 0 ? (
          <p className="p-5 text-mist">No SOL lines are listed right now. The next listing is at 08:00 UTC.</p>
        ) : (
          <table className="w-full min-w-[560px] text-left text-[14px] num">
            <thead className="t-label">
              <tr className="border-b border-seam">
                {["Line", "Fillable", ...SIZES.map((s) => `Cover ${usd(s, 0)}`)].map((h) => <th key={h} className="px-4 py-3 font-normal">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {depth.data.map((r) => (
                <tr key={r.market.address} className="border-b border-seam last:border-0">
                  <td className="px-4 py-2.5 text-bone">
                    <Link href={explorerAddressUrl(r.market.address)}>SOL {r.market.direction === "down" ? "≤" : "≥"} {price(r.market.barrier)}</Link>
                  </td>
                  <td className="px-4 py-2.5">{usd(r.fillable, 0)}</td>
                  {r.quotes.map((q, i) => <td key={SIZES[i]} className="px-4 py-2.5">{q === null ? "not enough depth" : usd(q)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <h3 className="t-h3 mb-1 mt-10">Settlement history</h3>
      <p className="t-fine mb-3">
        {markets.data ? `${resolved.length} markets resolved, ${touchedCount} touched and paid` : "Loading"}
        {u ? `, ${usd(u.paidUsd)} claimed so far (${u.claims} claims)` : ""}.
      </p>
      <div className="card overflow-x-auto" data-testid="proof-settlements">
        {!markets.data ? (
          <Skeleton className="h-[120px]" />
        ) : resolved.length === 0 ? (
          <p className="p-5 text-mist">No market has resolved yet.</p>
        ) : (
          <table className="w-full min-w-[640px] text-left text-[14px] num">
            <thead className="t-label">
              <tr className="border-b border-seam">
                {["Market", "Outcome", "Touch price", "Touch time", "Resolved"].map((h) => <th key={h} className="px-4 py-3 font-normal">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {resolved.slice(0, 12).map((m) => {
                const sig = u?.resolveSigs[m.address];
                return (
                  <tr key={m.address} className="border-b border-seam last:border-0">
                    <td className="px-4 py-2.5 text-bone">{m.asset} {m.direction === "down" ? "≤" : "≥"} {price(m.barrier)}</td>
                    <td className={`px-4 py-2.5 ${m.touched ? "text-brass" : ""}`}>{m.touched ? "Touched, paid" : "Not touched"}</td>
                    <td className="px-4 py-2.5">{m.touched && m.touchPrice ? price(m.touchPrice) : "–"}</td>
                    <td className="px-4 py-2.5">{m.touched && m.touchTime ? dateTime(m.touchTime) : "–"}</td>
                    <td className="px-4 py-2.5">
                      <Link href={sig ? explorerTxUrl(sig) : explorerAddressUrl(m.address)}>{sig ? "transaction" : "market account"}</Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <h3 className="t-h3 mb-3 mt-10">Usage</h3>
      <div className="card-pad grid gap-6 sm:grid-cols-2 lg:grid-cols-4" data-testid="proof-usage">
        {u ? (
          <>
            <Cell label="Covers sold" value={num(u.buys, 0)} sub={`${u.sells} sold back`} />
            <Cell label="Volume" value={usd(u.volumeUsd, 0)} sub={CLUSTER === "devnet" ? "test money" : "USDC"} />
            <Cell label="Unique wallets" value={num(u.wallets, 0)} sub={`${u.outsideWallets} outside, ${u.wallets - u.outsideWallets} ours`} />
            <Cell label="Swaps from outside" value={num(u.outsideSwaps, 0)} sub="not the project's own wallets" />
          </>
        ) : usage.error ? (
          <p className="text-mist sm:col-span-4">Usage numbers could not be read just now.</p>
        ) : (
          <Skeleton className="h-[72px] sm:col-span-4" />
        )}
      </div>
      <p className="t-fine mt-3">
        Read from {CLUSTER === "devnet" ? "Solana devnet" : "Solana mainnet"} transactions{DATA_MODE === "mock" ? " (sample figures: this build runs on demo data)" : ""}. “Ours” are the project’s deployer, keeper and test trader wallets; every other wallet counts as outside, which includes the team’s own personal test wallets.
      </p>
    </section>
  );
}
