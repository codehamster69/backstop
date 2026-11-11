// Wick report: how often a leveraged perp position opened at 08:00 UTC would have touched its liquidation
// price within the next 24 hours, and how often the price was back on the safe side afterwards.
//   HERMES_API_KEY=... pnpm --filter @backstop/scripts wick-report
// Writes apps/web/lib/wick-report.json (committed). Source: Pyth Pro history API, 1-minute candles.
//
// Method (stated on the page too):
//  - 180 daily positions per asset, long and short, at 5x, 10x and 20x, opened at the 08:00 UTC price.
//  - Liquidation distance = 1/leverage less a 1% maintenance allowance (a simplification: real venues add
//    borrow and funding fees and use their own mark price).
//  - Touched = a 1-minute low (long) or high (short) reached the liquidation price within 24 hours of opening.
//  - Back = the 1-minute close one hour (and 24 hours) after the first touch was on the safe side of the line.
//  - Cover cost = the keeper's model price for a 24h touch cover: touchProbability(spot, barrier, sigma, 1)
//    with sigma = realizedVol of the trailing 7 days of hourly closes (the keeper's own estimate), per 1 USD paid
//    on a touch, before the 2% swap fee. Cover paid = 1 USD for each touched day.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { touchProbability } from "@backstop/core";
import { realizedVol } from "../services/keeper/src/vol.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, "../apps/web/lib/wick-report.json");
const KEY = process.env.HERMES_API_KEY;
if (!KEY) throw new Error("HERMES_API_KEY is not set (see /mnt/project-files/backstop/keys/hermes.env)");

const DAY = 86_400;
const DAYS = 180;
const ASSETS = ["SOL", "BTC", "ETH"] as const;
const LEVERAGES = [5, 10, 20] as const;
const MAINT = 0.01;
const HISTORY = "https://pyth.dourolabs.app/v1/fixed_rate@200ms/history";

interface Bars {
  t: number[];
  o: number[];
  h: number[];
  l: number[];
  c: number[];
}

async function fetchRange(asset: string, from: number, to: number): Promise<Bars> {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(`${HISTORY}?symbol=Crypto.${asset}/USD&resolution=1&from=${from}&to=${to}`, {
        headers: { Authorization: `Bearer ${KEY}` },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = (await res.json()) as Bars & { s: string };
      if (j.s !== "ok") throw new Error(`status ${j.s}`);
      return j;
    } catch (e) {
      if (i >= 4) throw e;
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
}

async function fetchAll(asset: string, from: number, to: number): Promise<Map<number, { o: number; h: number; l: number; c: number }>> {
  const m = new Map<number, { o: number; h: number; l: number; c: number }>();
  for (let s = from; s < to; s += 20 * DAY) {
    const b = await fetchRange(asset, s, Math.min(to, s + 20 * DAY));
    b.t.forEach((t, i) => m.set(t, { o: b.o[i]!, h: b.h[i]!, l: b.l[i]!, c: b.c[i]! }));
  }
  return m;
}

const now = Math.floor(Date.now() / 1000);
// The last position is the latest 08:00 UTC whose 24 hour window has fully elapsed.
const day0 = Math.floor(now / DAY) * DAY;
let lastOpen = day0 + 8 * 3600;
while (lastOpen + DAY > now) lastOpen -= DAY;
const firstOpen = lastOpen - (DAYS - 1) * DAY;

interface Row {
  asset: string;
  side: "long" | "short";
  leverage: number;
  days: number;
  touched: number;
  backIn1h: number;
  backIn24h: number;
  /** Mean model price of a 24h cover per 1 USD paid on a touch. */
  avgPremiumPerUsd: number;
  premiumsPaid: number; // sum over days, per 1 USD of cover each day
  coverPaid: number; // = touched
}

const rows: Row[] = [];
for (const asset of ASSETS) {
  const bars = await fetchAll(asset, firstOpen - 7 * DAY, lastOpen + DAY + 3600);
  const at = (t: number) => bars.get(t);
  const hourly: { t: number; c: number }[] = [];
  for (const [t, b] of bars) if (t % 3600 === 0) hourly.push({ t, c: b.c });
  hourly.sort((a, b) => a.t - b.t);

  for (const side of ["long", "short"] as const)
    for (const lev of LEVERAGES) {
      const dist = 1 / lev - MAINT;
      const row: Row = { asset, side, leverage: lev, days: 0, touched: 0, backIn1h: 0, backIn24h: 0, avgPremiumPerUsd: 0, premiumsPaid: 0, coverPaid: 0 };
      for (let open = firstOpen; open <= lastOpen; open += DAY) {
        const start = at(open);
        if (!start) continue;
        const spot = start.o;
        const liq = side === "long" ? spot * (1 - dist) : spot * (1 + dist);
        const sigma = realizedVol(hourly.filter((h) => h.t > open - 7 * DAY && h.t <= open).map((h) => h.c));
        const premium = touchProbability(spot, liq, sigma, 1);
        row.days++;
        row.premiumsPaid += premium;
        let touchAt: number | null = null;
        for (let t = open; t < open + DAY; t += 60) {
          const b = at(t);
          if (!b) continue;
          if (side === "long" ? b.l <= liq : b.h >= liq) {
            touchAt = t;
            break;
          }
        }
        if (touchAt === null) continue;
        row.touched++;
        row.coverPaid++;
        const safe = (t: number) => {
          const b = at(t);
          return b !== undefined && (side === "long" ? b.c > liq : b.c < liq);
        };
        if (safe(touchAt + 3600)) row.backIn1h++;
        if (safe(touchAt + DAY)) row.backIn24h++;
      }
      row.avgPremiumPerUsd = row.days ? row.premiumsPaid / row.days : 0;
      rows.push(row);
      console.log(asset, side, `${lev}x`, `days ${row.days} touched ${row.touched} back1h ${row.backIn1h} back24h ${row.backIn24h} avgPrem ${(row.avgPremiumPerUsd * 100).toFixed(2)}% paid/prem ${(row.premiumsPaid ? row.coverPaid / row.premiumsPaid : 0).toFixed(2)}`);
    }
}

const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
const report = {
  generatedAt: new Date().toISOString(),
  window: { firstOpenUtc: new Date(firstOpen * 1000).toISOString(), lastOpenUtc: new Date(lastOpen * 1000).toISOString(), days: DAYS },
  source: "Pyth Pro history API, 1-minute candles (Crypto.SOL/USD, BTC/USD, ETH/USD)",
  method: [
    "Positions open at the 08:00 UTC price each day, long and short, at 5x, 10x and 20x.",
    "Liquidation distance is 1/leverage less a 1% maintenance allowance. Real venues add fees and use their own mark price.",
    "Touched: a 1-minute low (long) or high (short) reached the liquidation price within 24 hours of opening.",
    "Back: the 1-minute close one hour (or 24 hours) after the first touch was on the safe side of the liquidation price.",
    "Cover cost: Backstop's model price for a 24 hour touch cover, per 1 USD paid on a touch, before the 2% swap fee. Volatility is the keeper's estimate (trailing 7 days of hourly closes).",
  ],
  rows: rows.map((r) => ({ ...r, avgPremiumPerUsd: r4(r.avgPremiumPerUsd), premiumsPaid: r4(r.premiumsPaid) })),
};
fs.writeFileSync(OUT, JSON.stringify(report, null, 2) + "\n");
console.log("wrote", path.relative(process.cwd(), OUT));
