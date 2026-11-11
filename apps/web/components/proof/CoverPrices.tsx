"use client";

// Live prices for a $1,000 SOL long at three leverages, from the real pools; model price where no line is listed.
import { coverTokens, selectCoverMarket, touchProbability, type PerpPosition } from "@backstop/core";
import { useApp } from "@/components/Providers";
import { Skeleton } from "@/components/ui";
import { dateTime, pct, price, usd } from "@/lib/format";
import { useAsync } from "@/lib/hooks";

const SIZE = 1000;
const MAINT = 0.01;
const MODEL_VOL = 0.8; // the keeper's default volatility when it has no history
const LEVERAGES = [5, 10, 20] as const;

interface Row {
  leverage: number;
  liq: number;
  tokens: number;
  premium: number;
  source: "pool" | "model";
  expiry: number;
}

/** Next 08:00 UTC after `now` (unix seconds). */
function next0800(now: number): number {
  const day = Math.floor(now / 86400) * 86400;
  return day + 8 * 3600 > now ? day + 8 * 3600 : day + 86400 + 8 * 3600;
}

export function CoverPrices() {
  const { data } = useApp();
  const state = useAsync(async (): Promise<Row[]> => {
    const [markets, spots] = await Promise.all([data.fetchTouchMarkets({ activeOnly: true }), data.getSpotPrices()]);
    const spot = spots.SOL;
    const now = Date.now() / 1000;
    // Ignore short-lived test lines: a real cover has hours left.
    const sol = markets.filter((m) => m.asset === "SOL" && m.direction === "down" && m.endTs - now > 3600);
    const expiry = next0800(now);
    const sameExpiry = sol.filter((x) => x.endTs === expiry);
    // Fall back to the earliest listed expiry when the next 08:00 has no lines yet.
    const lines = sameExpiry.length ? sameExpiry : sol.filter((x) => x.endTs === Math.min(...sol.map((m) => m.endTs)));
    const end = lines[0]?.endTs ?? expiry;
    return Promise.all(
      LEVERAGES.map(async (leverage): Promise<Row> => {
        const liq = spot * (1 - (1 / leverage - MAINT));
        const pos: PerpPosition = { venue: "manual", asset: "SOL", side: "long", sizeUsd: SIZE, collateralUsd: SIZE / leverage, entryPrice: spot, liqPrice: liq, leverage };
        const tokens = coverTokens(pos, 1);
        const m = selectCoverMarket(pos, lines, now);
        if (m) {
          try {
            const q = await data.quoteCover(m, tokens);
            return { leverage, liq, tokens, premium: q.premiumUsd, source: "pool", expiry: end };
          } catch {
            /* fall through to the model */
          }
        }
        return { leverage, liq, tokens, premium: tokens * touchProbability(spot, liq, MODEL_VOL, Math.max(0, (end - now) / 86400)), source: "model", expiry: end };
      }),
    );
  }, [data]);

  const rows = state.data;
  return (
    <section aria-label="Price of cover" className="mt-10" data-testid="cover-prices">
      <h2 className="t-title mb-2">What cover costs right now</h2>
      <p className="mb-5 max-w-[66ch] text-mist">
        A {usd(SIZE, 0)} SOL long, covering its whole collateral{rows?.[0] ? `, expiring ${dateTime(rows[0].expiry)}` : ""}.
      </p>
      {!rows ? (
        <Skeleton className="h-[120px]" />
      ) : (
        <div className="grid gap-4 sm:grid-cols-3">
          {rows.map((r) => (
            <div key={r.leverage} className="card-pad" data-testid={`price-${r.leverage}x`}>
              <div className="t-label">{r.leverage}x long, liquidated near {price(r.liq)}</div>
              <div className="t-figure num mt-2 text-brass">{r.premium > 0 && r.premium < 0.01 ? "under $0.01" : usd(r.premium)}</div>
              <div className="num mt-1 text-[13px] text-mist">
                {r.premium > 0 && r.premium < 0.01 ? "under 0.01%" : pct(r.premium / SIZE, 2)} of the position · pays {usd(r.tokens, 0)} on a touch
              </div>
              <div className="t-fine mt-2">{r.source === "pool" ? "Live pool quote" : "model price, no line listed"}</div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
