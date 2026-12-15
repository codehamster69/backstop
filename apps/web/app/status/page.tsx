"use client";

import Link from "next/link";
import { marketName } from "@backstop/core";
import type { TouchMarketView } from "@backstop/core";
import { useApp } from "@/components/Providers";
import { ErrorNote, PageTitle, Skeleton } from "@/components/ui";
import { CLUSTER, explorerTxUrl } from "@/lib/config";
import { countdown, shortAddr, usd } from "@/lib/format";
import { useAsync, useNow } from "@/lib/hooks";
import { normalizeStatus, type KeeperStatus } from "@/lib/keeperHealth";

/** "3 h 12 min", "45 min", "20 s". */
function span(sec: number): string {
  if (sec < 90) return `${Math.round(sec)} s`;
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  if (h >= 48) return `${Math.round(sec / 86400)} days`;
  return h ? `${h} h ${m} min` : `${m} min`;
}

const utc = (t: number) => new Date(t * 1000).toUTCString().slice(5, 22) + " UTC";
const SOURCE_LABEL: Record<string, string> = { hermes: "Pyth Hermes", "pyth-onchain": "Pyth on-chain feed" };

const addrUrl = (a: string) => `https://explorer.solana.com/address/${a}${CLUSTER === "devnet" ? "?cluster=devnet" : ""}`;

function ago(sec: number): string {
  if (sec < 90) return `${Math.max(0, Math.round(sec))}s ago`;
  if (sec < 5400) return `${Math.round(sec / 60)} min ago`;
  if (sec < 172800) return `${Math.round(sec / 3600)} h ago`;
  return `${Math.round(sec / 86400)} d ago`;
}

/** Next 08:00 UTC after `now`. */
function nextRoll(now: number): number {
  const day = 86400;
  const t = Math.floor(now / day) * day + 8 * 3600;
  return t > now ? t : t + day;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-seam py-3 last:border-0">
      <span className="t-label">{label}</span>
      <span className="text-right">{children}</span>
    </div>
  );
}

function MarketLink({ m }: { m: TouchMarketView }) {
  return (
    <a className="underline underline-offset-[3px]" href={addrUrl(m.address)} target="_blank" rel="noreferrer">
      {marketName(m.asset, m.direction, m.barrier, m.endTs)}
    </a>
  );
}

export default function StatusPage() {
  const { data } = useApp();
  const now = useNow(1000);
  const keeper = useAsync<KeeperStatus>(async () => {
    const res = await fetch("/api/keeper", { cache: "no-store" });
    const status = normalizeStatus(await res.json().catch(() => null));
    if (!status) throw new Error("The keeper's status could not be read right now.");
    return status;
  }, []);
  const markets = useAsync(() => data.fetchTouchMarkets(), [data]);

  const k = keeper.data?.source === "health" ? keeper.data.health : undefined;
  const chain = keeper.data?.source === "chain" ? keeper.data.chain : undefined;
  const all = markets.data ?? [];
  const live = all.filter((m) => !m.resolved && m.endTs > now);
  const touched = all.filter((m) => m.touchTime).sort((a, b) => b.touchTime! - a.touchTime!)[0];
  const resolved = all.filter((m) => m.resolved).sort((a, b) => b.endTs - a.endTs)[0];
  const furthest = live.reduce((t, m) => Math.max(t, m.endTs), 0);
  const unfunded = live.filter((m) => m.liquidityUsd === 0).length;
  const lag = k?.lastTickAt != null ? now - k.lastTickAt : null;
  // Expired markets still waiting to be resolved: the clearest on-chain sign the keeper has stopped.
  const overdue = all.filter((m) => !m.resolved && m.endTs < now - 1800).length;
  const chainLag = chain?.lastTxAt != null ? now - chain.lastTxAt : null;
  // The keeper only sends a transaction when there is work, and the daily roll at 08:00 UTC always is.
  const chainHealthy = !!chain && chainLag !== null && chainLag < 26 * 3600 && overdue === 0 && !markets.loading;
  const healthy = k ? k.status === "ok" && lag !== null && lag < 120 : chainHealthy;
  const known = !!k || !!chain;

  return (
    <div className="page">
      <PageTitle title="Status" sub="Is the keeper awake? It posts price touches, resolves expired markets and lists new ones, so a traveller is paid without anyone clicking." />

      <section className="card-pad mt-8" aria-label="Keeper">
        <div className="flex items-center gap-3">
          <span
            aria-hidden
            className="inline-block h-3 w-3 rounded-full"
            style={{ background: !known ? "#8a97a8" : healthy ? "#3ddc97" : "#ff5c4a" }}
          />
          <h2 className="t-label" style={{ fontSize: 16 }}>
            {keeper.loading && !known ? "Checking the keeper…" : !known ? "Keeper status unavailable" : healthy ? "Keeper is running" : "Keeper needs attention"}
          </h2>
        </div>
        {keeper.error && !known && <div className="mt-4"><ErrorNote message={keeper.error} onRetry={undefined} /></div>}
        {chain && (
          <div className="mt-4">
            <p className="t-fine mb-2">Read from the keeper wallet&apos;s transactions on {CLUSTER}.</p>
            <Row label="Last keeper transaction">
              {chain.lastTxAt !== null ? ago(now - chain.lastTxAt) : "none found"}
              {chain.lastTxSignature && (
                <> · <a className="underline" href={explorerTxUrl(chain.lastTxSignature)} target="_blank" rel="noreferrer">tx</a></>
              )}
            </Row>
            <Row label="Transactions in the last day">
              {chain.txLastDay}
              {chain.failedLastDay > 0 && ` · ${chain.failedLastDay} failed`}
            </Row>
            <Row label="Expired markets waiting to resolve">{markets.loading && !markets.data ? "checking" : overdue}</Row>
            <Row label="Wallet">
              {chain.sol !== null ? `${chain.sol.toFixed(2)} SOL` : "–"}{" "}
              <a className="t-fine underline" href={addrUrl(chain.wallet)} target="_blank" rel="noreferrer">{shortAddr(chain.wallet)}</a>
            </Row>
          </div>
        )}
        {k && (
          <div className="mt-4">
            <Row label="Last seen">{lag !== null ? ago(lag) : "starting"}</Row>
            <Row label="Ticks since start">{k.ticks}</Row>
            <Row label="Wallet">
              {k.wallet.sol !== null ? `${k.wallet.sol.toFixed(2)} SOL` : "–"} · {k.wallet.usdc !== null ? usd(k.wallet.usdc, 0) : "–"} {CLUSTER === "devnet" ? "mUSDC" : "USDC"}{" "}
              <a className="t-fine underline" href={addrUrl(k.wallet.address)} target="_blank" rel="noreferrer">{shortAddr(k.wallet.address)}</a>
            </Row>
            {k.uptime && (
              <>
                <Row label={`Since ${utc(k.uptime.since)}`}>
                  {k.uptime.ticks} ticks · {k.uptime.failedTicks} failed
                  {k.uptime.ticks > 0 && ` (${(100 * (1 - k.uptime.failedTicks / k.uptime.ticks)).toFixed(1)}% clean)`}
                </Row>
                <Row label="Longest gap">
                  {k.uptime.longestGap ? `${span(k.uptime.longestGap.secs)} · ${utc(k.uptime.longestGap.from)} to ${utc(k.uptime.longestGap.to)}` : "none"}
                  {!k.uptime.persisted && <span className="t-fine"> (counted since the last restart)</span>}
                </Row>
              </>
            )}
            {k.runway !== undefined && (
              <Row label="SOL runway">
                {!k.runway || k.runway.burnPerDay === null
                  ? "measuring (needs an hour of readings)"
                  : k.runway.runwayDays === null
                    ? "no SOL spent in the last day"
                    : `${k.runway.burnPerDay.toFixed(3)} SOL a day · lasts ${k.runway.runwayDays.toFixed(1)} days, to ${utc(k.runway.emptyAt!).slice(0, 11)}`}
              </Row>
            )}
            {k.sources && (
              <>
                <Row label="RPC">
                  {k.sources.rpc.current}
                  {k.sources.rpc.order.length > 1 && <span className="t-fine"> · fallback {k.sources.rpc.order.filter((u) => u !== k.sources!.rpc.current).join(", ")}</span>}
                  {k.sources.rpc.failovers > 0 && <span className="t-fine"> · {k.sources.rpc.failovers} switches</span>}
                </Row>
                <Row label="Price source">
                  {Object.entries(k.sources.prices).length
                    ? Object.entries(k.sources.prices).map(([a, s]) => `${a}: ${s ? (SOURCE_LABEL[s] ?? s) : "paused, no fresh feed"}`).join(" · ")
                    : "starting"}
                </Row>
              </>
            )}
            <Row label="Build">{k.version}{k.dryRun ? " (dry run)" : ""}</Row>
            {k.lastError && now - k.lastError.at < 3600 && (
              <Row label="Last problem">
                <span className="text-flare">{k.lastError.message.slice(0, 160)}</span> <span className="t-fine">{ago(now - k.lastError.at)}</span>
              </Row>
            )}
            {k.alerts.map((a) => (
              <div key={a} className="mt-3"><ErrorNote message={a} /></div>
            ))}
          </div>
        )}
      </section>

      <section className="card-pad mt-6" aria-label="Markets">
        <h2 className="t-label" style={{ fontSize: 16 }}>Markets</h2>
        {markets.loading && !markets.data ? (
          <Skeleton className="mt-4 h-24" />
        ) : (
          <div className="mt-4">
            <Row label="Live now">{live.length}{unfunded ? ` (${unfunded} waiting for liquidity)` : ""}</Row>
            <Row label="Next daily roll">in {countdown(nextRoll(now), now)} · 08:00 UTC</Row>
            <Row label="Furthest listed expiry">{furthest ? new Date(furthest * 1000).toUTCString().slice(5, 22) + " UTC" : "none"}</Row>
            <Row label="Last touch">
              {touched ? <><MarketLink m={touched} /> · {ago(now - touched.touchTime!)}</> : "none yet"}
              {k?.lastTouch?.signature && (
                <> · <a className="underline" href={explorerTxUrl(k.lastTouch.signature)} target="_blank" rel="noreferrer">tx</a></>
              )}
            </Row>
            <Row label="Last resolution">
              {resolved ? <><MarketLink m={resolved} /> · {ago(now - resolved.endTs)}</> : "none yet"}
              {k?.lastResolution?.signature && (
                <> · <a className="underline" href={explorerTxUrl(k.lastResolution.signature)} target="_blank" rel="noreferrer">tx</a></>
              )}
            </Row>
          </div>
        )}
        {markets.error && <div className="mt-4"><ErrorNote message={markets.error} /></div>}
      </section>

      <p className="text-mist">
        Want the numbers behind the submission? <Link href="/proof" className="underline underline-offset-[3px] hover:text-bone">Live proof</Link> counts swaps, plans, renewals and payouts straight from the chain.
      </p>
    </div>
  );
}
