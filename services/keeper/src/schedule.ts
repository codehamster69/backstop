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
