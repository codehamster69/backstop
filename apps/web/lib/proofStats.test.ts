import { describe, expect, it } from "vitest";
import { loadStats } from "./proofStats";

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

describe("loadStats", () => {
  it("returns the report with its asOf time", async () => {
    const r = await loadStats("https://k.example/", (async () => json({ asOf: 5, during: { swaps: 1 } })) as never);
    expect(r).toEqual({ ok: true, report: { asOf: 5, during: { swaps: 1 } } });
  });
  it("says so when the keeper is unreachable or not ready, and never returns numbers", async () => {
    const down = await loadStats("https://k.example", (async () => { throw new Error("boom"); }) as never);
    expect(down.ok).toBe(false);
    const early = await loadStats("https://k.example", (async () => json({ error: "x" }, 503)) as never);
    expect(early).toMatchObject({ ok: false });
    const bad = await loadStats("https://k.example", (async () => json({ nothing: true })) as never);
    expect(bad.ok).toBe(false);
    expect((await loadStats(undefined)).ok).toBe(false);
  });
});

describe("loadSnapshot", () => {
  it("returns the committed chain count with its asOf time and no live price claims", async () => {
    const { loadSnapshot } = await import("./proofStats");
    const s = loadSnapshot();
    expect(s).not.toBeNull();
    expect(typeof s!.asOf).toBe("number");
    expect(s!.during.swaps).toBeGreaterThan(0);
    expect(s!.assets).toEqual([]);
  });
});
