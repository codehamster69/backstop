// Keeper status for /status. The hosted health endpoint may be gone or answer junk (Railway's
// "Application not found" JSON came back as 200), so every field is checked before the page sees it,
// and when the endpoint fails the status is read from the keeper wallet's own on-chain transactions.

export interface KeeperHealth {
  status: "ok" | "degraded";
  alerts: string[];
  version: string;
  now: number;
  lastTickAt: number | null;
  lastError: { at: number; message: string } | null;
  ticks: number;
  lastTouch: { market: string; at: number; signature?: string } | null;
  lastResolution: { market: string; at: number; signature?: string; detail?: string } | null;
  wallet: { address: string; sol: number | null; usdc: number | null };
  dryRun: boolean;
  uptime?: {
    since: number;
    ticks: number;
    failedTicks: number;
    firstTickAt: number | null;
    lastTickAt: number | null;
    longestGap: { secs: number; from: number; to: number } | null;
    persisted: boolean;
  };
  runway?: { sol: number; burnPerDay: number | null; runwayDays: number | null; emptyAt: number | null; measuredOverSecs: number } | null;
  sources?: {
    rpc: { current: string; order: string[]; failovers: number };
    prices: Record<string, string | null>;
  };
}

/** Read from the chain when the health endpoint is down. */
export interface KeeperChainStatus {
  wallet: string;
  sol: number | null;
  lastTxAt: number | null;
  lastTxSignature: string | null;
  txLastDay: number;
  failedLastDay: number;
}

export type KeeperStatus = { source: "health"; health: KeeperHealth } | { source: "chain"; chain: KeeperChainStatus };

export const KEEPER_WALLET = "DR1x5pMWxFC8DtbG2ciTdNkx15pVhVpqfpMpAXsZsgyE";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

function event(v: unknown): { market: string; at: number; signature?: string; detail?: string } | null {
  if (!isObj(v)) return null;
  const market = str(v.market);
  const at = num(v.at);
  if (market === null || at === null) return null;
  return { market, at, signature: str(v.signature) ?? undefined, detail: str(v.detail) ?? undefined };
}

/** A health body the page can render, or null when it is not one (wrong shape, an error page, anything). */
export function normalizeHealth(body: unknown): KeeperHealth | null {
  if (!isObj(body)) return null;
  if (body.status !== "ok" && body.status !== "degraded") return null;
  const wallet = isObj(body.wallet) ? body.wallet : null;
  const address = wallet ? str(wallet.address) : null;
  if (!wallet || !address) return null;
  const lastError = isObj(body.lastError) && num(body.lastError.at) !== null && str(body.lastError.message) !== null
    ? { at: body.lastError.at as number, message: body.lastError.message as string }
    : null;

  let uptime: KeeperHealth["uptime"];
  if (isObj(body.uptime) && num(body.uptime.since) !== null) {
    const u = body.uptime;
    const g = isObj(u.longestGap) && num(u.longestGap.secs) !== null && num(u.longestGap.from) !== null && num(u.longestGap.to) !== null
      ? { secs: u.longestGap.secs as number, from: u.longestGap.from as number, to: u.longestGap.to as number }
      : null;
    uptime = {
      since: u.since as number,
      ticks: num(u.ticks) ?? 0,
      failedTicks: num(u.failedTicks) ?? 0,
      firstTickAt: num(u.firstTickAt),
      lastTickAt: num(u.lastTickAt),
      longestGap: g,
      persisted: u.persisted === true,
    };
  }

  let runway: KeeperHealth["runway"];
  if (body.runway === null) runway = null;
  else if (isObj(body.runway)) {
    const r = body.runway;
    runway = {
      sol: num(r.sol) ?? 0,
      burnPerDay: num(r.burnPerDay),
      runwayDays: num(r.runwayDays),
      emptyAt: num(r.emptyAt),
      measuredOverSecs: num(r.measuredOverSecs) ?? 0,
    };
    if (runway.runwayDays !== null && runway.emptyAt === null) runway.runwayDays = null;
  }

  let sources: KeeperHealth["sources"];
  if (isObj(body.sources) && isObj(body.sources.rpc)) {
    const rpc = body.sources.rpc;
    const order = Array.isArray(rpc.order) ? rpc.order.filter((x): x is string => typeof x === "string") : [];
    const prices: Record<string, string | null> = {};
    if (isObj(body.sources.prices)) for (const [k, v] of Object.entries(body.sources.prices)) prices[k] = str(v);
    sources = { rpc: { current: str(rpc.current) ?? "unknown", order, failovers: num(rpc.failovers) ?? 0 }, prices };
  }

  return {
    status: body.status,
    alerts: Array.isArray(body.alerts) ? body.alerts.filter((a): a is string => typeof a === "string") : [],
    version: str(body.version) ?? "unknown",
    now: num(body.now) ?? Math.floor(Date.now() / 1000),
    lastTickAt: num(body.lastTickAt),
    lastError,
    ticks: num(body.ticks) ?? 0,
    lastTouch: event(body.lastTouch),
    lastResolution: event(body.lastResolution),
    wallet: { address, sol: num(wallet.sol), usdc: num(wallet.usdc) },
    dryRun: body.dryRun === true,
    uptime,
    runway,
    sources,
  };
}

/** The /api/keeper answer, checked again in the browser so a bad deploy of either side can't crash the page. */
export function normalizeStatus(body: unknown): KeeperStatus | null {
  if (!isObj(body)) return null;
  if (body.source === "health") {
    const health = normalizeHealth(body.health);
    return health ? { source: "health", health } : null;
  }
  if (body.source === "chain" && isObj(body.chain)) {
    const c = body.chain;
    const wallet = str(c.wallet);
    if (!wallet) return null;
    return {
      source: "chain",
      chain: {
        wallet,
        sol: num(c.sol),
        lastTxAt: num(c.lastTxAt),
        lastTxSignature: str(c.lastTxSignature),
        txLastDay: num(c.txLastDay) ?? 0,
        failedLastDay: num(c.failedLastDay) ?? 0,
      },
    };
  }
  return null;
}

/** Summarises the keeper wallet's recent signatures (newest first, as getSignaturesForAddress returns them). */
export function summarizeSignatures(
  sigs: { signature: string; blockTime?: number | null; err: unknown }[],
  now: number,
): Pick<KeeperChainStatus, "lastTxAt" | "lastTxSignature" | "txLastDay" | "failedLastDay"> {
  const timed = sigs.filter((s) => typeof s.blockTime === "number");
  const day = timed.filter((s) => now - (s.blockTime as number) < 86400);
  const last = timed[0];
  return {
    lastTxAt: last ? (last.blockTime as number) : null,
    lastTxSignature: last ? last.signature : null,
    txLastDay: day.length,
    failedLastDay: day.filter((s) => s.err != null).length,
  };
}
