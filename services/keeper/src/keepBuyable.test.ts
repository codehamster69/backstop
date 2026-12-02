import { PublicKey } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import { keepBuyable, TOP_UP_USDC } from "./jobs/keepBuyable.js";
import { listMarkets } from "./jobs/listMarkets.js";
import { market, mockDeps, NOW } from "./testkit.js";

describe("keepBuyable", () => {
  it("tops up the pool of a line that rejects buys until a buy passes, and leaves healthy lines alone", async () => {
    const bad = market({ endTs: NOW + 86400, liquidityUsd: 4 });
    const good = market({ endTs: NOW + 86400, liquidityUsd: 90 });
    const { deps, client } = mockDeps({ markets: [bad, good], config: { dryRun: false } });
    const states = ["insolvent", "insolvent", "ok"];
    client.buyCheck = vi.fn(async (pm: PublicKey) => (pm.toBase58() === bad.pmMarket ? (states.shift() as "ok") : "ok"));
    client.topUpPool = vi.fn(async () => "sig-topup");
    const r = await keepBuyable(deps);
    expect(client.topUpPool).toHaveBeenCalledTimes(2);
    expect(client.topUpPool).toHaveBeenCalledWith(new PublicKey(bad.pmMarket), TOP_UP_USDC);
    expect(r).toMatchObject({ done: 1, skipped: 1, failed: 0 });
    // Runs at most every 10 minutes.
    expect(await keepBuyable(deps)).toMatchObject({ done: 0, skipped: 0 });
  });

  it("does not spend in dry run, and fails loudly when top-ups do not help", async () => {
    const bad = market({ endTs: NOW + 86400, liquidityUsd: 4 });
    const dry = mockDeps({ markets: [bad], config: { dryRun: true } });
    dry.client.buyCheck = vi.fn(async () => "insolvent" as const);
    dry.client.topUpPool = vi.fn();
    expect(await keepBuyable(dry.deps)).toMatchObject({ skipped: 1 });
    expect(dry.client.topUpPool).not.toHaveBeenCalled();

    const live = mockDeps({ markets: [bad], config: { dryRun: false } });
    live.client.buyCheck = vi.fn(async () => "insolvent" as const);
    live.client.topUpPool = vi.fn(async () => "sig");
    expect(await keepBuyable(live.deps)).toMatchObject({ failed: 1 });
    expect(live.client.topUpPool).toHaveBeenCalledTimes(4);
  });
});

describe("MIN_SEED_PRICE_BPS", () => {
  it("does not list rungs whose fair price is below the floor", async () => {
    const { deps, client } = mockDeps({ config: { dryRun: false, pctSteps: [0.1], minSeedPriceBps: 500 } });
    await listMarkets(deps);
    expect(client.createTouchMarket).not.toHaveBeenCalled();
    const near = mockDeps({ config: { dryRun: false, pctSteps: [0.02], minSeedPriceBps: 500 } });
    await listMarkets(near.deps);
    expect(near.client.createTouchMarket).toHaveBeenCalled();
  });
});
