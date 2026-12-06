import { handleAlertRequest, statusFor } from "./alerts/link.js";
import http from "node:http";
import type { JobResult, KeeperClient, KeeperDeps, Logger } from "./types.js";
import { rpcLabel } from "./rpc.js";
import type { SolRunway, UptimeData, UptimeLog } from "./uptime.js";

export const LOW_SOL = 0.3;
export const MAX_FAILED_TICKS = 3;
/** Alert when the measured SOL burn empties the wallet sooner than this. */
export const RUNWAY_ALERT_DAYS = 3;
/** A loop that has not finished a tick for this long counts as stuck. */
export const STALE_TICK_SECS = 300;

interface Event {
  market: string;
  at: number;
  signature?: string;
  detail?: string;
}

export interface HealthSnapshot {
  status: "ok" | "degraded";
  alerts: string[];
  version: string;
  startedAt: number;
  now: number;
  lastTickAt: number | null;
  lastTickMs: number | null;
  lastError: { at: number; message: string } | null;
  failedTicksInARow: number;
  ticks: number;
  jobs: Record<string, JobResult & { lastRunAt: number }>;
  lastTouch: Event | null;
  lastResolution: Event | null;
  wallet: { address: string; sol: number | null; usdc: number | null };
  dryRun: boolean;
  /** HW02: counted from the hackathon start, survives restarts when a volume is mounted. */
  uptime?: Omit<UptimeData, "sol"> & { persisted: boolean };
  runway?: SolRunway | null;
  sources?: {
    rpc: { current: string; order: string[]; failovers: number; routed: string[]; lastSwitch: { at: number; from: string; to: string; reason: string } | null };
    prices: Record<string, string | null>;
    priceErrors: Record<string, string>;
  };
}

/** In-memory record of what the loop has done. Read by `/health`; losing it on restart is harmless. */
export class HealthTracker {
  readonly startedAt: number;
  ticks = 0;
  lastTickAt: number | null = null;
  lastTickMs: number | null = null;
  failedTicksInARow = 0;
  lastError: HealthSnapshot["lastError"] = null;
  jobs: HealthSnapshot["jobs"] = {};
  lastTouch: Event | null = null;
  lastResolution: Event | null = null;

  constructor(
    startedAt: number,
    readonly uptime?: UptimeLog,
    readonly persisted = false,
  ) {
    this.startedAt = startedAt;
  }

  noteTouch(e: Event) {
    this.lastTouch = e;
  }
  noteResolution(e: Event) {
    this.lastResolution = e;
  }
  noteError(at: number, message: string) {
    this.lastError = { at, message };
  }

  /** Records a finished tick. A tick fails when any job reports a failure. */
  recordTick(results: JobResult[], at: number, ms: number) {
    this.ticks++;
    this.lastTickAt = at;
    this.lastTickMs = ms;
    for (const r of results) this.jobs[r.job] = { ...r, lastRunAt: at };
    const failed = results.some((r) => r.failed > 0);
    this.uptime?.recordTick(at, failed);
    this.failedTicksInARow = failed ? this.failedTicksInARow + 1 : 0;
  }

  alerts(now: number, sol: number | null): string[] {
    const out: string[] = [];
    if (sol !== null && sol < LOW_SOL) out.push(`keeper wallet low on SOL (${sol.toFixed(3)} < ${LOW_SOL})`);
    if (this.failedTicksInARow >= MAX_FAILED_TICKS) out.push(`${this.failedTicksInARow} failed ticks in a row`);
    if (this.lastTickAt !== null && now - this.lastTickAt > STALE_TICK_SECS) out.push("no tick finished in the last 5 minutes");
    return out;
  }
}

export interface HealthEnv {
  tracker: HealthTracker;
  client: Pick<KeeperClient, "walletSolBalance" | "walletUsdcBalance">;
  walletAddress: string;
  version: string;
  dryRun: boolean;
  now(): number;
  log: Logger;
  sources?: KeeperDeps["sources"];
  alerts?: KeeperDeps["alerts"];
  /** FN02: serves GET /stats. */
  stats?: KeeperDeps["stats"];
}

export async function snapshot(env: HealthEnv): Promise<HealthSnapshot> {
  const t = env.tracker;
  const [sol, usdc] = await Promise.all([
    env.client.walletSolBalance().catch(() => null),
    env.client.walletUsdcBalance().catch(() => null),
  ]);
  const now = env.now();
  const alerts = t.alerts(now, sol);
  const runway = t.uptime?.runway(now) ?? null;
  if (runway?.runwayDays != null && runway.runwayDays < RUNWAY_ALERT_DAYS) alerts.push(`keeper SOL lasts ${runway.runwayDays.toFixed(1)} more days at the current burn`);
  return {
    status: alerts.length ? "degraded" : "ok",
    alerts,
    version: env.version,
    startedAt: t.startedAt,
    now,
    lastTickAt: t.lastTickAt,
    lastTickMs: t.lastTickMs,
    lastError: t.lastError,
    failedTicksInARow: t.failedTicksInARow,
    ticks: t.ticks,
    jobs: t.jobs,
    lastTouch: t.lastTouch,
    lastResolution: t.lastResolution,
    wallet: { address: env.walletAddress, sol, usdc },
    dryRun: env.dryRun,
    uptime: t.uptime && (({ sol: _s, ...u }) => ({ ...u, longestGap: t.uptime!.longestGapNow(now), persisted: t.persisted }))(t.uptime.data),
    runway,
    sources: env.sources && {
      rpc: {
        current: rpcLabel(env.sources.rpc.urls[env.sources.rpc.current]!),
        order: env.sources.rpc.urls.map(rpcLabel),
        failovers: env.sources.rpc.failovers,
        routed: [...env.sources.rpc.unsupported].map((k) => {
          const [i, m] = k.split(":");
          return `${m} avoids ${rpcLabel(env.sources!.rpc.urls[Number(i)]!)}`;
        }),
        lastSwitch: env.sources.rpc.lastSwitch,
      },
      prices: env.sources.prices.servedBy as Record<string, string | null>,
      priceErrors: env.sources.prices.lastError as Record<string, string>,
    },
  };
}

/** Serves `GET /health` (200 ok, 503 degraded) and `GET /` for the platform's probe. Balances are cached for 30s. */
export function startHealthServer(port: number, env: HealthEnv): http.Server {
  let cache: { at: number; snap: HealthSnapshot } | null = null;
  const server = http.createServer(async (req, res) => {
    if (env.alerts && req.url?.startsWith("/alerts")) {
      await serveAlerts(env, req, res);
      return;
    }
    if (env.stats && req.url?.split("?")[0] === "/stats") {
      // Public, read-only numbers: any origin may read them.
      const headers = { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*" };
      if (req.method === "OPTIONS") res.writeHead(204, { ...headers, "access-control-allow-methods": "GET" }).end();
      else if (req.method !== "GET") res.writeHead(405, headers).end();
      else {
        const r = env.stats.latest();
        res.writeHead(r ? 200 : 503, headers).end(JSON.stringify(r ?? { error: "stats not ready yet" }));
      }
      return;
    }
    if (req.method !== "GET" || (req.url !== "/health" && req.url !== "/")) {
      res.writeHead(404).end();
      return;
    }
    try {
      if (!cache || Date.now() - cache.at > 30_000) cache = { at: Date.now(), snap: await snapshot(env) };
      res.writeHead(cache.snap.status === "ok" ? 200 : 503, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify(cache.snap));
    } catch (e) {
      env.log.error("health snapshot failed", { error: String(e) });
      res.writeHead(500).end();
    }
  });
  server.listen(port, "0.0.0.0");
  return server;
}

/** Personal alerts API (called by the site's server route): POST /alerts with a signed body, GET /alerts?wallet=. */
async function serveAlerts(env: HealthEnv, req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const svc = env.alerts!;
  const send = (status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(body));
  };
  try {
    if (req.method === "GET") {
      const wallet = new URL(req.url!, "http://x").searchParams.get("wallet") ?? "";
      return send(200, { ...statusFor(svc.store, wallet), bot: svc.botName, persisted: svc.store.persisted });
    }
    if (req.method !== "POST") return send(405, { error: "method not allowed" });
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 4096) return send(413, { error: "too large" });
    }
    const out = handleAlertRequest(svc.store, JSON.parse(raw), env.now(), svc.botName);
    return send(out.status, out.body);
  } catch {
    return send(400, { error: "bad request" });
  }
}
