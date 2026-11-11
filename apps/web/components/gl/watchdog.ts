/**
 * Frame time watchdog for the GL hero. Pure: feed it frame intervals, it says what to do.
 *
 * Window 1 (1.5 s): average above the budget drops the pixel ratio to 1 (the caller gives up at once
 * when the ratio already is 1).
 * Window 2 (1.5 s more, only if window 1 failed): still above the budget gives up on GL.
 * A first window over 3x the budget (72 ms) gives up at once: no pixel ratio saves that.
 * PX05: windows were 2 s; at 4x CPU throttle the switch then took about 5.5 s from the scene's start.
 */

export const WATCHDOG = {
  windowMs: 1500,
  budgetMs: 24,
  /** A first window this far over budget is hopeless even at pixel ratio 1: give up without a second window. */
  hopelessMs: 72,
  /** Intervals longer than this are a pause (tab switch, debugger), not a frame. */
  ignoreAboveMs: 1000,
  /** This many pause-length frames in a row is not a pause but a device that cannot draw: give up. */
  maxLongInARow: 3,
  /** Ignore the first frames: the first draw compiles shaders. */
  warmupFrames: 3,
} as const;

export type WatchdogPhase = "first" | "second" | "ok" | "fallback";
export type WatchdogAction = "none" | "lower-dpr" | "fallback" | "ok";

export type WatchdogState = {
  phase: WatchdogPhase;
  /** Time measured in the current window, ms. */
  elapsed: number;
  sum: number;
  frames: number;
  seen: number;
  /** Pause-length frames in a row (PX05). */
  long: number;
};

export const watchdogStart = (): WatchdogState => ({ phase: "first", elapsed: 0, sum: 0, frames: 0, seen: 0, long: 0 });

/** Average frame time of the current window, ms (0 before any frame). */
export const watchdogAverage = (s: WatchdogState): number => (s.frames ? s.sum / s.frames : 0);

/**
 * One frame. `frameMs` is the time since the previous frame.
 * Returns the next state and the action to take now (taken once, when a window closes).
 */
export function watchdogStep(
  s: WatchdogState,
  frameMs: number,
): { state: WatchdogState; action: WatchdogAction; /** Average of the window just closed, ms (0 if none closed). */ closedAvg: number } {
  if (s.phase === "ok" || s.phase === "fallback") return { state: s, action: "none", closedAvg: 0 };
  const seen = s.seen + 1;
  if (seen > WATCHDOG.warmupFrames && frameMs > WATCHDOG.ignoreAboveMs) {
    // one long frame is a pause (debugger, a hitch); several in a row is a device far too slow to measure
    const long = s.long + 1;
    if (long >= WATCHDOG.maxLongInARow) return { state: { ...s, seen, long, phase: "fallback" }, action: "fallback", closedAvg: frameMs };
    return { state: { ...s, seen, long }, action: "none", closedAvg: 0 };
  }
  if (seen <= WATCHDOG.warmupFrames || !(frameMs > 0)) {
    return { state: { ...s, seen }, action: "none", closedAvg: 0 };
  }
  const next: WatchdogState = { ...s, seen, long: 0, elapsed: s.elapsed + frameMs, sum: s.sum + frameMs, frames: s.frames + 1 };
  if (next.elapsed < WATCHDOG.windowMs) return { state: next, action: "none", closedAvg: 0 };
  const closedAvg = watchdogAverage(next);
  const slow = closedAvg > WATCHDOG.budgetMs;
  if (!slow) return { state: { ...next, phase: "ok" }, action: "ok", closedAvg };
  if (s.phase === "first" && closedAvg > WATCHDOG.hopelessMs) return { state: { ...next, phase: "fallback" }, action: "fallback", closedAvg };
  if (s.phase === "first") return { state: { phase: "second", elapsed: 0, sum: 0, frames: 0, seen, long: 0 }, action: "lower-dpr", closedAvg };
  return { state: { ...next, phase: "fallback" }, action: "fallback", closedAvg };
}

/** Pixel ratio for a canvas: device ratio capped at 2, 1.5 below 760px wide. */
export function pixelRatioFor(devicePixelRatio: number, cssWidth: number): number {
  const cap = cssWidth < 760 ? 1.5 : 2;
  return Math.max(1, Math.min(devicePixelRatio || 1, cap));
}
