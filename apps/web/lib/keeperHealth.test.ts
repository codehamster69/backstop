import { describe, expect, it } from "vitest";
import { normalizeHealth, normalizeStatus, summarizeSignatures } from "./keeperHealth";

describe("keeper health", () => {
  it("rejects Railway's 'Application not found' body (the Dec 15 /status crash)", () => {
    const body = { status: "error", code: 404, message: "Application not found", request_id: "x" };
    expect(normalizeHealth(body)).toBeNull();
    expect(normalizeStatus(body)).toBeNull();
  });

  it("rejects junk without throwing", () => {
    for (const b of [null, undefined, "x", 3, [], {}, { status: "ok" }, { status: "ok", wallet: {} }, { source: "chain", chain: {} }])
      expect(normalizeStatus(b)).toBeNull();
  });

  it("fills missing fields of a real health body", () => {
    const h = normalizeHealth({ status: "ok", wallet: { address: "W" }, runway: { sol: 1, runwayDays: 3 }, uptime: { since: 1, longestGap: { secs: 1 } } });
    expect(h).not.toBeNull();
    expect(h!.alerts).toEqual([]);
    expect(h!.wallet).toEqual({ address: "W", sol: null, usdc: null });
    expect(h!.runway!.runwayDays).toBeNull(); // no emptyAt, so no date to print
    expect(h!.uptime!.longestGap).toBeNull();
    expect(normalizeStatus({ source: "health", health: { status: "degraded", wallet: { address: "W" } } })?.source).toBe("health");
  });

  it("summarises the keeper wallet's signatures", () => {
    const now = 100_000;
    const s = summarizeSignatures(
      [
        { signature: "a", blockTime: now - 60, err: null },
        { signature: "b", blockTime: now - 120, err: { x: 1 } },
        { signature: "c", blockTime: null, err: null },
        { signature: "d", blockTime: now - 90_000, err: null },
      ],
      now,
    );
    expect(s).toEqual({ lastTxAt: now - 60, lastTxSignature: "a", txLastDay: 2, failedLastDay: 1 });
    expect(summarizeSignatures([], now).lastTxAt).toBeNull();
  });
});
