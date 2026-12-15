import type { Metadata } from "next";
import Link from "next/link";
import { PageTitle } from "@/components/ui";
import { explorerTxUrl } from "@/lib/config";
import { STALE_AFTER_SECS, loadStats, loadSnapshot, type AssetStatus, type RecentItem, type StatsReport, type Window } from "@/lib/proofStats";

export const metadata: Metadata = { title: "Live proof | Backstop", description: "Every number we quote, counted from the chain by the keeper, split before and during the hackathon." };
export const revalidate = 300;

const SPLIT = "Dec 1 13:30 UTC";
const n = (v: number | undefined, d = 0) => (v === undefined ? "n/a" : v.toLocaleString("en-US", { maximumFractionDigits: d }));
const usd = (v: number | undefined) => (v === undefined ? "n/a" : `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const utc = (t: number) => new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";

function rows(w: Window | null): [string, string][] {
  if (!w) return [];
  const pair = (a: number | undefined, b: number | undefined) => (a === undefined ? "n/a" : `${n(a)} (${n(b)})`);
  return [
    ["Swaps (buys / sells)", w.swaps === undefined ? "n/a" : `${n(w.swaps)} (${n(w.buys)} / ${n(w.sells)})`],
    ["Volume, mock USDC", usd(w.volumeUsd)],
    ["Swap fees, mock USDC", usd(w.feesUsd)],
    ["Unattributed wallets (all wallets)", pair(w.outsideWallets, w.wallets)],
    ["Swaps by unattributed wallets", n(w.swapsExcludingOurs)],
    ["Markets listed", n(w.markets)],
    ["Cover plans opened", n(w.plansOpened)],
    ["Plan renewals", n(w.renewals)],
    ["Touches recorded", n(w.touchesRecorded)],
    ["Covers claimed after a touch", w.claims === undefined ? "n/a" : `${n(w.claims)} (${usd(w.claimedUsd)})`],
    ["Instant payouts at the touch", w.instantPayouts === undefined ? "n/a" : `${n(w.instantPayouts)} (${usd(w.instantPayoutUsd)})`],
  ];
}

function Block({ title, sub, w, testId }: { title: string; sub: string; w: Window | null; testId: string }) {
  return (
    <section className="rounded-panel border border-seam p-6" aria-label={title} data-testid={testId}>
      <h2 className="t-title" style={{ fontSize: 26 }}>{title}</h2>
      <p className="mt-1 text-[13px] text-mist">{sub}</p>
      <dl className="mt-5">
        {rows(w).map(([k, v]) => (
          <div key={k} className="flex items-baseline justify-between gap-4 border-t border-seam py-2.5 first:border-t-0">
            <dt className="text-mist">{k}</dt>
            <dd className="num text-bone">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Recent({ title, items }: { title: string; items: RecentItem[] }) {
  return (
    <div className="min-w-0">
      <h3 className="t-label">{title}</h3>
      {items.length === 0 ? (
        <p className="mt-2 text-[13px] text-mist">None yet.</p>
      ) : (
        <ul className="mt-2">
          {items.map((i) => (
            <li key={i.sig} className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-seam py-2 text-[13px] first:border-t-0">
              <a href={explorerTxUrl(i.sig)} target="_blank" rel="noreferrer" className="num underline underline-offset-[3px]">
                {i.at ? utc(i.at) : "time unknown"}
              </a>
              <span className="text-mist">
                {i.usd !== undefined ? `${usd(i.usd)} · ` : ""}
                {i.ours ? "ours" : "unattributed"} {i.wallet}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AssetRow({ a }: { a: AssetStatus }) {
  const live = a.status === "live";
  const text = live ? `live, price ${a.ageSecs ?? "?"}s old${a.source ? ` (${a.source === "pyth-onchain" ? "Pyth sponsored on-chain feed" : a.source})` : ""}` : `paused: ${a.reason ?? "no price"}`;
  return (
    <li className="flex items-baseline justify-between gap-4 border-t border-seam py-2.5 first:border-t-0" data-testid={`asset-${a.asset}`}>
      <span className="text-bone">{a.asset}</span>
      <span className={live ? "text-bone" : "text-mist"}>{text}</span>
    </li>
  );
}

function Report({ r, now, offline }: { r: StatsReport; now: number; offline?: boolean }) {
  const age = now - r.asOf;
  const stale = age > STALE_AFTER_SECS;
  return (
    <>
      <p className="num text-[13px] text-mist" data-testid="proof-asof">
        Counted from the chain by the keeper at {utc(r.asOf)} ({age < 90 ? "just now" : age < 5400 ? `${Math.round(age / 60)} min ago` : `${Math.round(age / 3600)} h ago`}). {offline ? "A fixed snapshot." : "Refreshed about every 30 minutes; this page reloads its copy every 5."}
      </p>
      {offline && (
        <p role="alert" className="rounded-panel border border-seam2 p-4 text-bone" data-testid="proof-snapshot">
          The keeper&apos;s live stats feed is offline, so these are the numbers from the last full count, taken at the time above from the same chain history. Every transaction below links to the explorer. The <Link className="underline underline-offset-[3px]" href="/status">status page</Link> shows the keeper&apos;s latest on-chain activity.
        </p>
      )}
      {stale && !offline && (
        <p role="alert" className="rounded-panel border border-seam2 p-4 text-bone" data-testid="proof-stale">
          These numbers are more than 2 hours old: the keeper has stopped refreshing them. Treat them as a snapshot from the time above, not as live.
        </p>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <Block title={`Before ${SPLIT}`} sub={`The base built in November. A fixed count written on ${r.beforeWrittenAt ? r.beforeWrittenAt.slice(0, 10) : "Dec 2"}, never recomputed. Items marked n/a were not counted then.`} w={r.before} testId="proof-before" />
        <Block title="During the hackathon" sub={`Everything since ${SPLIT}, counted by the keeper from transaction history.`} w={r.during} testId="proof-during" />
      </div>
      <p className="max-w-[72ch] text-[13px] text-mist">The two blocks are never added together. Wallets are labeled &ldquo;unattributed&rdquo; when they are not in our published list of project wallets. They are not confirmed users: devnet wallets are anonymous, and wallets funded by our free trial faucet count as unattributed.</p>

      <section className="rounded-panel border border-seam p-6" aria-label="Vault and prices">
        <div className="grid gap-8 md:grid-cols-2">
          <div>
            <h2 className="t-title" style={{ fontSize: 26 }}>Vault</h2>
            <p className="num mt-3 text-bone" data-testid="proof-vault-tvl">{r.vault ? `${usd(r.vault.tvlUsd)} mock USDC` : "n/a"}</p>
            <p className="mt-1 text-[13px] text-mist">{r.vault ? `Underwriter vault, epoch ${r.vault.epoch}, ${r.vault.state}.` : "The vault could not be read at the last count."}</p>
          </div>
          <div>
            <h2 className="t-title" style={{ fontSize: 26 }}>Price feeds</h2>
            <ul className="mt-3">{r.assets.length ? r.assets.map((a) => <AssetRow key={a.asset} a={a} />) : <li className="text-mist">Not read at the last count.</li>}</ul>
            <p className="mt-2 text-[13px] text-mist">Pyth now needs a paid key for its public price service, so the keeper uses Pyth&rsquo;s free sponsored feeds on devnet. &ldquo;Live&rdquo; means the feed updated within the last 5 minutes; the keeper lists new markets only while it is under 75 seconds old, so a feed can be live here and briefly skip a listing.</p>
          </div>
        </div>
      </section>

      <section aria-label="Recent actions" className="rounded-panel border border-seam p-6">
        <h2 className="t-title" style={{ fontSize: 26 }}>Latest actions, each one a transaction</h2>
        <p className="mt-1 text-[13px] text-mist">Up to 10 per kind, newest first, only from the hackathon window. Each time opens Solana Explorer on devnet.</p>
        <div className="mt-5 grid gap-8 md:grid-cols-2 lg:grid-cols-3">
          <Recent title="Swaps" items={r.recent.swaps} />
          <Recent title="Cover plans opened" items={r.recent.plans} />
          <Recent title="Plan renewals" items={r.recent.renewals} />
          <Recent title="Touches recorded" items={r.recent.touches} />
          <Recent title="Instant payouts" items={r.recent.payouts} />
          <Recent title="Covers claimed" items={r.recent.claims} />
        </div>
      </section>

      <ul className="max-w-[72ch] text-[13px] text-mist">
        {r.notes.map((t) => (
          <li key={t}>{t}</li>
        ))}
        <li>
          Check the program yourself: <a className="underline underline-offset-[3px]" href={`https://explorer.solana.com/address/${r.programId}?cluster=devnet`} target="_blank" rel="noreferrer">{r.programId}</a>. Our <Link className="underline underline-offset-[3px]" href="/status">keeper status</Link> is live too.
        </li>
      </ul>
    </>
  );
}

export default async function ProofPage() {
  const res = await loadStats();
  const snap = res.ok ? null : loadSnapshot();
  return (
    <div className="page">
      <PageTitle title="Live proof" sub="Every figure we quote, counted from the chain, split into what existed before the hackathon and what was built during it." />
      {res.ok ? (
        <Report r={res.report} now={Math.floor(Date.now() / 1000)} />
      ) : snap ? (
        <Report r={snap} now={Math.floor(Date.now() / 1000)} offline />
      ) : (
        <p role="alert" className="rounded-panel border border-seam2 p-4 text-bone" data-testid="proof-unreachable">
          {res.reason} No numbers are shown rather than old ones. The <Link className="underline underline-offset-[3px]" href="/status">status page</Link> shows whether the keeper is running.
        </p>
      )}
    </div>
  );
}
