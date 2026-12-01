import { PublicKey } from "@solana/web3.js";
import { describe, expect, it, vi } from "vitest";
import type { PlanView } from "@backstop/sdk";
import { payoutPlans, renewPlans } from "./jobs/renew.js";
import { JOBS } from "./tick.js";
import { NOW, market, mockDeps, newKey } from "./testkit.js";

const DAY = 86_400;
// NOW is 08:00 UTC; the next daily expiry is NOW + DAY.
const plan = (p: Partial<PlanView> = {}): PlanView => ({
  address: newKey().toBase58(),
  owner: newKey().toBase58(),
  asset: "SOL",
  direction: "down",
  distancePct: 0.1,
  tolerancePct: 0.03,
  coverUsd: 20,
  maxPremiumUsd: 5,
  maxPrice: 0.5,
  endTs: NOW + 7 * DAY,
  active: true,
  lastMarket: null,
  lastEndTs: 0,
  renewals: 0,
  totalPremiumUsd: 0,
  totalCoverUsd: 0,
  createdTs: NOW - DAY,
  ...p,
});

function withPlans(plans: PlanView[], markets = [market({ barrier: 135, endTs: NOW + DAY }), market({ barrier: 142, endTs: NOW + DAY })]) {
  const m = mockDeps({ markets, spot: 150 });
  m.client.fetchPlans = vi.fn(async () => plans);
  m.client.renewPlan = vi.fn(async () => ({ premiumUsd: 3, signatures: ["sig-post", "sig-renew"] }));
  m.client.fetchPlanHoldings = vi.fn(async () => []);
  m.client.payoutPlan = vi.fn(async () => "sig-payout-plan");
  return m;
}

describe("renewPlans", () => {
  it("renews each due plan on the next daily market closest to its distance, with a fresh price", async () => {
    const p = plan();
    const m = withPlans([p, plan({ active: false }), plan({ lastEndTs: NOW + DAY })]);
    const res = await renewPlans(m.deps);
    expect(m.client.renewPlan).toHaveBeenCalledTimes(1);
    const [got, mkt, upd] = m.client.renewPlan.mock.calls[0]!;
    expect((got as PlanView).address).toBe(p.address);
    expect(mkt.barrier).toBe(135); // 10% below 150
    expect(upd).toBe("upd-150-" + NOW);
    expect(res.done).toBe(1);
    expect(res.skipped).toBe(1); // the one already renewed
  });

  it("falls through to the next closest line when the closest is too shallow for the price cap", async () => {
    const m = withPlans([plan()], [market({ barrier: 135, endTs: NOW + DAY }), market({ barrier: 136, endTs: NOW + DAY })]);
    m.client.renewPlan.mockResolvedValueOnce(null);
    const res = await renewPlans(m.deps);
    expect(m.client.renewPlan).toHaveBeenCalledTimes(2);
    expect(m.client.renewPlan.mock.calls[1]![1].barrier).toBe(136);
    expect(res.done).toBe(1);
  });

  it("passes HW02's already-posted on-chain price account through", async () => {
    const m = withPlans([plan()]);
    m.deps.prices.latest.mockResolvedValue({ base64: "", account: "PushAcct111", price: 150, publishTime: NOW, source: "pyth-onchain" });
    await renewPlans(m.deps);
    expect(m.client.renewPlan.mock.calls[0]![3]).toBe("PushAcct111");
  });

  it("skips when no market fits, on dry runs, and when sizing fails; never throws", async () => {
    const none = withPlans([plan({ distancePct: 0.3 })]);
    expect((await renewPlans(none.deps)).skipped).toBe(1);
    expect(none.client.renewPlan).not.toHaveBeenCalled();

    const dry = withPlans([plan()]);
    dry.deps.config.dryRun = true;
    await renewPlans(dry.deps);
    expect(dry.client.renewPlan).not.toHaveBeenCalled();

    const capped = withPlans([plan()]);
    capped.client.renewPlan.mockResolvedValueOnce(null);
    expect((await renewPlans(capped.deps)).skipped).toBe(1);

    const boom = withPlans([plan(), plan()]);
    boom.client.renewPlan.mockRejectedValueOnce(new Error("AlreadyRenewed"));
    const r = await renewPlans(boom.deps);
    expect(r.failed).toBe(1);
    expect(r.done).toBe(1);
  });

  it("runs right after listMarkets", () => {
    expect(JOBS.map((j) => j.name).slice(0, 2)).toEqual(["listMarkets", "renewPlans"]);
  });
});

describe("payoutPlans", () => {
  it("pays plan holdings in touched markets to the owner, within the reserve", async () => {
    const touched = market({ touched: true });
    const p = plan();
    const m = withPlans([p], [touched, market()]);
    m.client.fetchPlanHoldings.mockResolvedValue([{ market: touched, tokens: 20 }]);
    m.client.reserveUsd.mockResolvedValue(15);
    const res = await payoutPlans(m.deps);
    expect(m.client.payoutPlan).toHaveBeenCalledWith(p, new PublicKey(touched.pmMarket), 15);
    expect(res.done).toBe(1);
  });

  it("does nothing without touched markets", async () => {
    const m = withPlans([plan()], [market()]);
    await payoutPlans(m.deps);
    expect(m.client.fetchPlanHoldings).not.toHaveBeenCalled();
  });
});
