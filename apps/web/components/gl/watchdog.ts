/**
 * Frame time watchdog for the GL hero. Pure: feed it frame intervals, it says what to do.
 *
 * Window 1 (2 s): average above the budget drops the pixel ratio to 1.
 * Window 2 (2 s more, only if window 1 failed): still above the budget gives up on GL.
 */

export const WATCHDOG = {
  windowMs: 2000,
  budgetMs: 24,
  /** Intervals longer than this are a pause (tab switch, debugger), not a frame. */
  ignoreAboveMs: 1000,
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
};

export const watchdogStart = (): WatchdogState => ({ phase: "first", elapsed: 0, sum: 0, frames: 0, seen: 0 });

/** Average frame time of the current window, ms (0 before any frame). */
export const watchdogAverage = (s: WatchdogState): number => (s.frames ? s.sum / s.frames : 0);

/**
 * One frame. `frameMs` is the time since the previous frame.
 * Returns the next state and the action to take now (taken once, when a window closes).
 */
export function watchdogStep(s: WatchdogState, frameMs: number): { state: WatchdogState; action: WatchdogAction } {
  if (s.phase === "ok" || s.phase === "fallback") return { state: s, action: "none" };
  const seen = s.seen + 1;
  if (seen <= WATCHDOG.warmupFrames || !(frameMs > 0) || frameMs > WATCHDOG.ignoreAboveMs) {
    return { state: { ...s, seen }, action: "none" };
  }
  const next: WatchdogState = { ...s, seen, elapsed: s.elapsed + frameMs, sum: s.sum + frameMs, frames: s.frames + 1 };
  if (next.elapsed < WATCHDOG.windowMs) return { state: next, action: "none" };
  const slow = watchdogAverage(next) > WATCHDOG.budgetMs;
  if (!slow) return { state: { ...next, phase: "ok" }, action: "ok" };
  if (s.phase === "first") return { state: { phase: "second", elapsed: 0, sum: 0, frames: 0, seen }, action: "lower-dpr" };
  return { state: { ...next, phase: "fallback" }, action: "fallback" };
}

/** Pixel ratio for a canvas: device ratio capped at 2, 1.5 below 760px wide. */
export function pixelRatioFor(devicePixelRatio: number, cssWidth: number): number {
  const cap = cssWidth < 760 ? 1.5 : 2;
  return Math.max(1, Math.min(devicePixelRatio || 1, cap));
}
