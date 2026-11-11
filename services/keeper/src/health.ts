import http from "node:http";
import type { JobResult, KeeperClient, Logger } from "./types.js";

export const LOW_SOL = 0.3;
export const MAX_FAILED_TICKS = 3;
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

  constructor(startedAt: number) {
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
}

export async function snapshot(env: HealthEnv): Promise<HealthSnapshot> {
  const t = env.tracker;
  const [sol, usdc] = await Promise.all([
    env.client.walletSolBalance().catch(() => null),
    env.client.walletUsdcBalance().catch(() => null),
  ]);
  const now = env.now();
  const alerts = t.alerts(now, sol);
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
  };
}

/** Serves `GET /health` (200 ok, 503 degraded) and `GET /` for the platform's probe. Balances are cached for 30s. */
export function startHealthServer(port: number, env: HealthEnv): http.Server {
  let cache: { at: number; snap: HealthSnapshot } | null = null;
  const server = http.createServer(async (req, res) => {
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
