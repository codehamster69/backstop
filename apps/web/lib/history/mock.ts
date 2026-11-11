// Demo ledger for the mock data layer (NEXT_PUBLIC_DATA=mock): built from the mock markets so
// every row links to a real market page. Signatures are fake and say so in the UI.
import type { TouchMarketView } from "@backstop/core";
import type { HistoryRecord } from "./parse";

export function mockHistory(markets: TouchMarketView[], nowSec: number): HistoryRecord[] {
  const [a, b, c] = markets;
  const out: HistoryRecord[] = [];
  if (a) {
    out.push({ signature: "mock-buy-1", blockTime: nowSec - 14 * 60, kind: "buy", market: a.pmMarket, tokens: 50, usdc: -21, price: 0.42 });
    out.push({ signature: "mock-sell-1", blockTime: nowSec - 3 * 3600, kind: "sell", market: a.pmMarket, tokens: 20, usdc: 8.1, price: 0.405 });
  }
  if (b) out.push({ signature: "mock-claim-1", blockTime: nowSec - 26 * 3600, kind: "claim", market: b.pmMarket, tokens: 50, usdc: 50 });
  if (c) out.push({ signature: "mock-lapsed-1", blockTime: nowSec - 3 * 86400, kind: "lapsed", market: c.pmMarket, tokens: 30, usdc: 0 });
  out.push({ signature: "mock-uw-1", blockTime: nowSec - 4 * 86400, kind: "underwrite", tokens: 100, usdc: -100 });
  out.push({ signature: "mock-wd-1", blockTime: nowSec - 2 * 86400, kind: "withdraw", tokens: 40, usdc: 41.2 });
  return out.sort((x, y) => (y.blockTime ?? 0) - (x.blockTime ?? 0));
}
