import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { describe, expect, it, vi } from "vitest";
import type { ActivityEvent, UsageEvent } from "@backstop/sdk/usage";
import { HealthTracker, startHealthServer } from "./health.js";
import { StatsService, assetStatuses, loadOurWallets, recentOf, type StatsReport } from "./stats.js";
import { SourceUnavailable } from "./hermes.js";

const SINCE = Date.parse("2026-12-01T13:30:00Z") / 1000;
const swap = (at: number | null, signer: string, usd: number): UsageEvent => ({ sig: `s${at}${signer}`, at, signer, kind: "swap", usdcLeg: usd * 1e6, buy: true, claimUsd: 0 });
const act = (at: number, name: ActivityEvent["name"], amountUsd = 0): ActivityEvent => ({ sig: `${name}${at}`, at, signer: "keeperkeeperkeeper", name, amountUsd });

describe("recentOf", () => {
  it("lists the newest in-window items per kind, flags our wallets, and caps at 10", () => {
    const ours = new Set(["mine"]);
    const swaps = [swap(SINCE - 5, "old", 9), ...Array.from({ length: 12 }, (_, i) => swap(SINCE + i, i % 2 ? "mine" : "otherwallet1234", 10 + i))];
    const r = recentOf(swaps, [act(SINCE + 1, "open_plan"), act(SINCE + 9, "payout", 3.5), act(SINCE + 2, "payout_plan", 1)], ours, SINCE);
    expect(r.swaps).toHaveLength(10);
    expect(r.swaps[0]!.at).toBe(SINCE + 11); // newest first
    expect(r.swaps.some((s) => s.at! < SINCE)).toBe(false);
    expect(r.swaps[0]!.ours).toBe(true);
    expect(r.swaps[1]!.wallet).toBe("othe…1234");
    expect(r.plans).toHaveLength(1);
    expect(r.payouts.map((p) => p.usd)).toEqual([3.5, 1]);
  });
});

describe("loadOurWallets", () => {
  it("reads self-wallets.txt, the keeper, SELF_WALLETS and the fixed deployer and treasury", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "docs-"));
    fs.writeFileSync(path.join(dir, "self-wallets.txt"), "# c\nAAA # one\n\nBBB\n");
    const s = loadOurWallets(dir, "KEEPER", "CCC, DDD");
    for (const a of ["AAA", "BBB", "KEEPER", "CCC", "DDD"]) expect(s.has(a)).toBe(true);
    expect(s.has("AQyooiXua88P6PH1VhLm1FVfpzgUTBTFS3RZmSER8yZj")).toBe(true);
  });
});

describe("StatsService schedule", () => {
  const mk = (cacheDir: string) =>
    new StatsService({ conn: {} as never, client: {} as never, ours: new Set(), beforeFile: path.join(cacheDir, "none.json"), cacheDir, now: () => 1000, log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, assets: async () => [] });
  it("is due at once with no report, then waits 5 minutes after a failed try, and never blocks (failure is logged)", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stats-"));
    const s = mk(dir);
    expect(s.latest()).toBeNull();
    expect(s.due(1000)).toBe(true);
    s.start(); // no stats-before.json: the refresh fails, start() must not throw
    await new Promise((r) => setTimeout(r, 20));
    expect(s.due(1100)).toBe(false); // retry only after 300 s
    expect(s.due(1400)).toBe(true);
  });
  it("serves the last report after a restart with its original asOf time", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stats-"));
    fs.writeFileSync(path.join(dir, "stats.json"), JSON.stringify({ asOf: 123, during: {} }));
    const s = mk(dir);
    expect(s.latest()?.asOf).toBe(123);
    expect(s.due(123 + 1799)).toBe(false);
    expect(s.due(123 + 1800 + 300)).toBe(true);
  });
});

describe("assetStatuses", () => {
  it("marks an asset live with its source and age, or paused with a plain reason", async () => {
    const prices = {
      async latest(a: string) {
        if (a === "SOL") return { base64: "", price: 100, publishTime: 990, source: "pyth-onchain" };
        if (a === "BTC") throw new SourceUnavailable("on-chain BTC price is 900s old");
        throw new SourceUnavailable("no sponsored ETH feed account on this cluster");
      },
      async at() {
        return null;
      },
    };
    const out = await assetStatuses(prices as never, ["SOL", "BTC", "ETH"], () => 1000)();
    expect(out[0]).toMatchObject({ asset: "SOL", status: "live", source: "pyth-onchain", ageSecs: 10 });
    expect(out[1]).toMatchObject({ asset: "BTC", status: "paused", reason: "the free on-chain feed is stale" });
    expect(out[2]).toMatchObject({ asset: "ETH", status: "paused", reason: "no price feed on devnet" });
  });
});

describe("GET /stats", () => {
  it("is 503 until a report exists, then serves it read-only with CORS", async () => {
    let report: StatsReport | null = null;
    const server = startHealthServer(0, {
      tracker: new HealthTracker(0),
      client: { walletSolBalance: async () => 1, walletUsdcBalance: async () => 1 },
      walletAddress: "w",
      version: "t",
      dryRun: false,
      now: () => 0,
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      stats: { latest: () => report } as never,
    });
    await new Promise((r) => server.once("listening", r));
    const port = (server.address() as { port: number }).port;
    const get = (method = "GET") =>
      new Promise<{ status: number; body: string; cors: string | undefined }>((res) => {
        const q = http.request({ port, path: "/stats", method }, (r) => {
          let b = "";
          r.on("data", (c) => (b += c));
          r.on("end", () => res({ status: r.statusCode!, body: b, cors: r.headers["access-control-allow-origin"] as string | undefined }));
        });
        q.end();
      });
    expect((await get()).status).toBe(503);
    report = { asOf: 5 } as StatsReport;
    const ok = await get();
    expect(ok.status).toBe(200);
    expect(JSON.parse(ok.body).asOf).toBe(5);
    expect(ok.cors).toBe("*");
    expect((await get("POST")).status).toBe(405);
    server.close();
  });
});
