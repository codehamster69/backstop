import snapshot from "./proofSnapshot.json";

// Shape of the keeper's GET /stats (services/keeper/src/stats.ts). Kept here as plain types: the site only reads it.
export interface RecentItem {
  sig: string;
  at: number | null;
  wallet: string;
  ours: boolean;
  usd?: number;
}

export interface Window {
  swaps?: number;
  buys?: number;
  sells?: number;
  volumeUsd?: number;
  feesUsd?: number;
  wallets?: number;
  ourWallets?: number;
  outsideWallets?: number;
  swapsExcludingOurs?: number;
  claims?: number;
  claimedUsd?: number;
  markets?: number;
  touchesPaid?: number;
  plansOpened?: number;
  renewals?: number;
  touchesRecorded?: number;
  instantPayouts?: number;
  instantPayoutUsd?: number;
}

export interface AssetStatus {
  asset: string;
  status: "live" | "paused";
  source: string | null;
  ageSecs: number | null;
  reason: string | null;
}

export interface StatsReport {
  asOf: number;
  since: string;
  before: Window | null;
  beforeWrittenAt: string | null;
  during: Window;
  vault: { tvlUsd: number; state: string; epoch: number } | null;
  recent: Record<"swaps" | "plans" | "renewals" | "touches" | "payouts" | "claims", RecentItem[]>;
  assets: AssetStatus[];
  cluster: string;
  programId: string;
  notes: string[];
}

export type StatsResult = { ok: true; report: StatsReport } | { ok: false; reason: string };

/** A report older than this is shown with a warning that the keeper has stopped refreshing it. */
export const STALE_AFTER_SECS = 2 * 3600;

/** Fetches the keeper's stats on the server. Never returns a cached "fresh" look: the page shows `asOf` and the error state. */
/**
 * The last full count, written from the chain by the keeper's own stats code (services/keeper snapshot) and committed
 * to proofSnapshot.json. Shown, with its asOf time and a banner, only when the live keeper feed is unreachable.
 */
export function loadSnapshot(): StatsReport | null {
  const r = snapshot as unknown as StatsReport | null;
  return r && typeof r.asOf === "number" && r.during ? r : null;
}

export async function loadStats(base = process.env.KEEPER_HEALTH_URL, f: typeof fetch = fetch): Promise<StatsResult> {
  if (!base) return { ok: false, reason: "The keeper address is not configured on this site." };
  try {
    const res = await f(`${base.replace(/\/$/, "")}/stats`, { next: { revalidate: 300 }, signal: AbortSignal.timeout(8000) } as RequestInit);
    if (res.status === 503) return { ok: false, reason: "The keeper is up but has not finished its first count yet. Try again in a few minutes." };
    if (!res.ok) return { ok: false, reason: `The keeper answered ${res.status}.` };
    const report = (await res.json()) as StatsReport;
    if (typeof report?.asOf !== "number" || !report.during) return { ok: false, reason: "The keeper sent numbers in a shape this page does not know." };
    return { ok: true, report };
  } catch {
    return { ok: false, reason: "The keeper did not answer, so there are no live numbers to show right now." };
  }
}
