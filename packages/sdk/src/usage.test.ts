import { describe, expect, it } from "vitest";
import { summarizeActivity, summarizeEvents, type ActivityEvent, type UsageEvent } from "./usage";

const SINCE = Date.parse("2026-12-01T13:30:00Z") / 1000;
const swap = (at: number | null, signer: string, usdc: number, buy = true): UsageEvent => ({ sig: `${signer}${at}`, at, signer, kind: "swap", usdcLeg: usdc * 1e6, buy, claimUsd: 0 });
const claim = (at: number, signer: string, usd: number): UsageEvent => ({ sig: `c${at}`, at, signer, kind: "claim", usdcLeg: 0, buy: false, claimUsd: usd });

describe("summarizeEvents time split", () => {
  const ours = new Set(["me"]);
  const events = [
    swap(SINCE - 1, "me", 10),
    swap(SINCE - 100, "old", 20, false),
    swap(SINCE, "me", 5), // exactly at the boundary belongs to "during"
    swap(SINCE + 60, "new", 100),
    swap(null, "ghost", 999), // no block time: never counted in a bounded window
    claim(SINCE - 5, "old", 7),
    claim(SINCE + 10, "new", 40),
  ];
  const before = summarizeEvents(events, ours, null, SINCE);
  const during = summarizeEvents(events, ours, SINCE, null);

  it("puts the boundary instant in 'during' and nothing in both", () => {
    expect(before.swaps).toBe(2);
    expect(during.swaps).toBe(2);
    expect(before.volumeUsd).toBe(30);
    expect(during.volumeUsd).toBe(105);
    expect(before.sells).toBe(1);
  });
  it("splits wallets and claims, never counting ours as outside", () => {
    expect(before).toMatchObject({ wallets: 2, ourWallets: 1, outsideWallets: 1, swapsExcludingOurs: 1, claims: 1, claimedUsd: 7 });
    expect(during).toMatchObject({ wallets: 2, ourWallets: 1, outsideWallets: 1, swapsExcludingOurs: 1, claims: 1, claimedUsd: 40 });
  });
  it("computes the 2% fee per window", () => {
    expect(during.feesUsd).toBe(2.1);
  });
  it("unbounded window counts everything including events without a time", () => {
    expect(summarizeEvents(events, ours, null, null).swaps).toBe(5);
  });
});

describe("summarizeActivity", () => {
  const act = (at: number | null, name: ActivityEvent["name"], amountUsd = 0): ActivityEvent => ({ sig: `${name}${at}`, at, signer: "k", name, amountUsd });
  it("counts plans, renewals, touches and instant payouts inside the window only", () => {
    const evs = [
      act(SINCE - 1, "open_plan"),
      act(SINCE, "open_plan"),
      act(SINCE + 5, "renew_cover"),
      act(SINCE + 6, "renew_cover"),
      act(SINCE + 7, "record_touch"),
      act(SINCE + 8, "payout", 12.5),
      act(SINCE + 9, "payout_plan", 7.25),
      act(null, "renew_cover"), // no block time: never "during"
      act(SINCE + 10, "collect_payout"), // not a counted kind
    ];
    expect(summarizeActivity(evs, SINCE, null)).toEqual({ plansOpened: 1, renewals: 2, touchesRecorded: 1, instantPayouts: 2, instantPayoutUsd: 19.75 });
  });
});
