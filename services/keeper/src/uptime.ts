import fs from "node:fs";
import path from "node:path";

/** Hackathon window opened Dec 1 2026 13:30 UTC; uptime is counted from here (HW02). */
export const DEFAULT_UPTIME_SINCE = 1796131800;
const DAY = 86400;
/** Keep a day of wallet samples (one every ~5 minutes). */
const MAX_SAMPLES = 400;

export interface UptimeData {
  since: number;
  ticks: number;
  failedTicks: number;
  firstTickAt: number | null;
  lastTickAt: number | null;
  /** Longest stretch with no finished tick, counted from `since` (so time before the first tick counts). */
  longestGap: { secs: number; from: number; to: number } | null;
  /** Wallet SOL readings, oldest first, for the burn rate. */
  sol: { at: number; sol: number }[];
}

export interface SolRunway {
  sol: number;
  /** SOL spent per day, measured from wallet readings (top-ups excluded). Null until an hour of readings. */
  burnPerDay: number | null;
  /** Days left at that rate. */
  runwayDays: number | null;
  /** Unix seconds when the wallet would run dry. */
  emptyAt: number | null;
  measuredOverSecs: number;
}

/**
 * Ticks, failed ticks and the longest gap since `since`, plus the wallet's SOL burn. Persisted
 * to a JSON file (a Railway volume) when `file` is set, so a redeploy does not reset the count
 * and the downtime of the redeploy itself shows up as a gap.
 */
export class UptimeLog {
  data: UptimeData;

  constructor(
    since: number,
    private readonly file?: string,
  ) {
    this.data = { since, ticks: 0, failedTicks: 0, firstTickAt: null, lastTickAt: null, longestGap: null, sol: [] };
    if (file) {
      try {
        const saved = JSON.parse(fs.readFileSync(file, "utf8")) as UptimeData;
        if (saved.since === since) this.data = { ...this.data, ...saved };
      } catch {
        // no file yet, or unreadable: start fresh
      }
    }
  }

  recordTick(at: number, failed: boolean) {
    const d = this.data;
    if (at < d.since) return;
    const prev = d.lastTickAt ?? d.since;
    const gap = at - prev;
    if (!d.longestGap || gap > d.longestGap.secs) d.longestGap = { secs: gap, from: prev, to: at };
    d.ticks++;
    if (failed) d.failedTicks++;
    d.firstTickAt ??= at;
    d.lastTickAt = at;
    this.save();
  }

  /** The current gap counts too: a keeper that stopped an hour ago has a gap of at least an hour. */
  longestGapNow(now: number): UptimeData["longestGap"] {
    const d = this.data;
    const open = now - (d.lastTickAt ?? d.since);
    if (!d.longestGap || open > d.longestGap.secs) return { secs: open, from: d.lastTickAt ?? d.since, to: now };
    return d.longestGap;
  }

  recordSol(at: number, sol: number) {
    const s = this.data.sol;
    s.push({ at, sol });
    if (s.length > MAX_SAMPLES) s.splice(0, s.length - MAX_SAMPLES);
    this.save();
  }

  runway(now: number): SolRunway | null {
    const s = this.data.sol.filter((x) => x.at >= now - DAY);
    const last = s[s.length - 1];
    if (!last) return null;
    let spent = 0;
    for (let i = 1; i < s.length; i++) spent += Math.max(0, s[i - 1]!.sol - s[i]!.sol);
    const over = last.at - s[0]!.at;
    if (over < 3600) return { sol: last.sol, burnPerDay: null, runwayDays: null, emptyAt: null, measuredOverSecs: over };
    const burnPerDay = (spent / over) * DAY;
    const runwayDays = burnPerDay > 0 ? last.sol / burnPerDay : null;
    return {
      sol: last.sol,
      burnPerDay,
      runwayDays,
      emptyAt: runwayDays === null ? null : Math.round(last.at + runwayDays * DAY),
      measuredOverSecs: over,
    };
  }

  private save() {
    if (!this.file) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.data));
      fs.renameSync(`${this.file}.tmp`, this.file);
    } catch {
      // a read-only or missing volume must not stop the keeper
    }
  }
}
