import { describe, expect, it } from "vitest";
import { dateLabel, marketSentence, signedPct } from "./marketText";

describe("marketSentence", () => {
  it("says or lower for a down barrier", () => {
    expect(marketSentence({ asset: "SOL", direction: "down", barrier: 141 })).toBe("SOL touches $141.00 or lower");
  });
  it("says or higher for an up barrier", () => {
    expect(marketSentence({ asset: "SOL", direction: "up", barrier: 156 })).toBe("SOL touches $156.00 or higher");
  });
  it("drops decimals above $10,000", () => {
    expect(marketSentence({ asset: "BTC", direction: "up", barrier: 112_100 })).toBe("BTC touches $112,100 or higher");
  });
});

describe("dateLabel", () => {
  it("formats in UTC", () => {
    expect(dateLabel(Date.UTC(2026, 10, 18, 8, 0) / 1000)).toBe("Nov 18, 08:00 UTC");
  });
});

describe("signedPct", () => {
  it("signs and rounds to one decimal", () => {
    expect(signedPct(-0.049)).toBe("-4.9%");
    expect(signedPct(0.052)).toBe("+5.2%");
  });
});
