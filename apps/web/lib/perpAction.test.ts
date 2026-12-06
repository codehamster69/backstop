import { describe, expect, it } from "vitest";
import type { PerpPosition, TouchMarketView } from "@backstop/core";
import { buildPerpAction, buildPerpStart, noLineReason, perpSizes, pickPerpLine } from "./perpAction";

const NOW = 1_800_000_000;
const DAY = NOW + 20 * 3600;
const mk = (barrier: number, direction: "down" | "up", over: Partial<TouchMarketView> = {}): TouchMarketView => ({
  address: `${direction}${barrier}`, pmMarket: "pm", asset: "SOL", direction, barrier, startTs: NOW - 1000, endTs: DAY,
  touched: false, resolved: false, yesPrice: 0.1, liquidityUsd: 200, ...over,
});
const pos = (side: "long" | "short", liqPrice: number, over: Partial<PerpPosition> = {}): PerpPosition => ({
  venue: "jupiter", asset: "SOL", side, sizeUsd: 1000, collateralUsd: 100, entryPrice: 100, liqPrice, leverage: 10, ...over,
});

describe("pickPerpLine", () => {
  const lines = [mk(80, "down"), mk(92, "down"), mk(95, "down"), mk(101, "down"), mk(105, "up"), mk(108, "up"), mk(115, "up")];

  it("long: nearest down line between liq and spot", () => {
    expect(pickPerpLine(pos("long", 90), lines, 100, NOW)?.address).toBe("down92");
  });
  it("short: nearest up line between spot and liq", () => {
    expect(pickPerpLine(pos("short", 110), lines, 100, NOW)?.address).toBe("up108");
  });
  it("never offers a line past the liquidation price", () => {
    // liq 96: down95 and down80 are past liq; down101 is above spot (already crossed)
    expect(pickPerpLine(pos("long", 96), lines, 100, NOW)).toBeNull();
    expect(pickPerpLine(pos("short", 104), lines, 100, NOW)).toBeNull();
  });
  it("liq beyond every line still picks the nearest inside line", () => {
    expect(pickPerpLine(pos("long", 50), lines, 100, NOW)?.address).toBe("down80");
  });
  it("no lines, other asset, empty, touched, expiring, or position already past liq: null", () => {
    expect(pickPerpLine(pos("long", 90), [], 100, NOW)).toBeNull();
    expect(pickPerpLine(pos("long", 90, { asset: "ETH" }), lines, 100, NOW)).toBeNull();
    expect(pickPerpLine(pos("long", 90), [mk(92, "down", { liquidityUsd: 0 })], 100, NOW)).toBeNull();
    expect(pickPerpLine(pos("long", 90), [mk(92, "down", { touched: true })], 100, NOW)).toBeNull();
    expect(pickPerpLine(pos("long", 90), [mk(92, "down", { endTs: NOW + 600 })], 100, NOW)).toBeNull();
    expect(pickPerpLine(pos("long", 101), lines, 100, NOW)).toBeNull();
  });
  it("prefers a line with six hours left over a nearer one about to expire", () => {
    const ms = [mk(91, "down", { endTs: NOW + 2 * 3600, address: "soon" }), mk(93, "down", { address: "roomy" })];
    expect(pickPerpLine(pos("long", 90), ms, 100, NOW)?.address).toBe("roomy");
    expect(pickPerpLine(pos("long", 90), [ms[0]!], 100, NOW)?.address).toBe("soon");
  });
});

describe("perpSizes", () => {
  it("quarter and half of collateral, capped at depth, deduped", () => {
    expect(perpSizes(pos("long", 90), 1000)).toEqual([25, 50]);
    expect(perpSizes(pos("long", 90), 30)).toEqual([25, 30]);
    expect(perpSizes(pos("long", 90), 20.7)).toEqual([20]);
    expect(perpSizes(pos("long", 90), 0.5)).toEqual([]);
    expect(perpSizes(pos("long", 90, { collateralUsd: 2 }), 100)).toEqual([1]);
  });
});

describe("cards", () => {
  const origin = "https://x.test";
  const W = "DR1x5pMWxFC8DtbG2ciTdNkx15pVhVpqfpMpAXsZsgyE";
  it("start card asks for a wallet or uses the connected one", () => {
    const a = buildPerpStart(origin);
    expect(a.links!.actions.map((l) => l.type)).toEqual(["post", "post"]);
    expect(a.links!.actions[1]!.href).toContain("{wallet}");
    expect(a.description).toMatch(/mainnet, read only/);
  });
  it("buy buttons go to the cover Action of the chosen line", () => {
    const a = buildPerpAction({ origin, wallet: W, offers: [{ pos: pos("long", 90), market: mk(92, "down"), sizes: [{ size: 25, premium: 2.6 }, { size: 50, premium: 5.3 }] }] });
    expect(a.links!.actions).toHaveLength(2);
    expect(a.links!.actions[0]).toMatchObject({ type: "transaction", href: `${origin}/api/actions/cover/down92?amount=25` });
    expect(a.description).toMatch(/devnet/);
  });
  it("no positions and no lines get a clear message and a link out", () => {
    const none = buildPerpAction({ origin, wallet: W, offers: [] });
    expect(none.title).toMatch(/No open Jupiter perps/);
    expect(none.links!.actions[0]!.type).toBe("external-link");
    const eth = pos("long", 2000, { asset: "ETH" });
    const nol = buildPerpAction({ origin, wallet: W, offers: [{ pos: eth, market: null, sizes: [], reason: noLineReason(eth, ["ETH"]) }] });
    expect(nol.description).toMatch(/ETH lines are paused/);
    expect(nol.links!.actions.every((l) => l.type !== "transaction")).toBe(true);
  });
});
