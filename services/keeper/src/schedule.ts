const DAY = 86_400;
const EXPIRY_HOUR = 8; // 08:00 UTC

/**
 * The next expiry (unix seconds) at least `minLeadSecs` away.
 * daily: every day 08:00Z. weekly: every Friday 08:00Z.
 */
export function nextExpiry(now: number, schedule: "daily" | "weekly", minLeadSecs: number): number {
  const earliest = now + minLeadSecs;
  const dayStart = Math.floor(earliest / DAY) * DAY;
  for (let d = 0; d < 15; d++) {
    const ts = dayStart + d * DAY + EXPIRY_HOUR * 3600;
    if (ts < earliest) continue;
    // 1970-01-01 was a Thursday; day-of-week 0 = Sunday.
    const dow = (Math.floor(ts / DAY) + 4) % 7;
    if (schedule === "daily" || dow === 5) return ts;
  }
  throw new Error("no expiry found");
}

/**
 * Every expiry the keeper should have a ladder for, with the distances to list at each.
 * `EXPIRY_SCHEDULE` picks the main product: daily keeps `dailyAhead` consecutive 08:00Z expiries
 * listed, weekly keeps the next Friday. `weeklyPctSteps` adds a Friday set on top; when a Friday is
 * also a daily expiry the two sets merge into one ladder.
 */
export function listingTargets(
  now: number,
  cfg: { expirySchedule: "daily" | "weekly"; dailyAhead: number; weeklyPctSteps: number[]; minLeadSecs: number },
  mainSteps: number[],
): { endTs: number; pctSteps: number[] }[] {
  const out = new Map<number, number[]>();
  const add = (endTs: number, steps: number[]) => out.set(endTs, [...new Set([...(out.get(endTs) ?? []), ...steps])].sort((a, b) => a - b));
  if (cfg.expirySchedule === "daily") {
    let from = now;
    for (let i = 0; i < cfg.dailyAhead; i++) {
      const ts = nextExpiry(from, "daily", cfg.minLeadSecs);
      add(ts, mainSteps);
      from = ts - cfg.minLeadSecs + 1; // next call must land after `ts`
    }
  } else add(nextExpiry(now, "weekly", cfg.minLeadSecs), mainSteps);
  if (cfg.weeklyPctSteps.length) add(nextExpiry(now, "weekly", cfg.minLeadSecs), cfg.weeklyPctSteps);
  return [...out].map(([endTs, pctSteps]) => ({ endTs, pctSteps })).sort((a, b) => a.endTs - b.endTs);
}
