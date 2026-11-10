import { describe, expect, it } from "vitest";
import { WATCHDOG, pixelRatioFor, watchdogStart, watchdogStep, type WatchdogAction, type WatchdogState } from "./watchdog";

/** Feed `ms` per frame for `total` ms; return the actions taken, in order. */
function feed(s: WatchdogState, ms: number, total: number): { state: WatchdogState; actions: WatchdogAction[] } {
  const actions: WatchdogAction[] = [];
  for (let t = 0; t < total; t += ms) {
    const r = watchdogStep(s, ms);
    s = r.state;
    if (r.action !== "none") actions.push(r.action);
  }
  return { state: s, actions };
}

describe("watchdog", () => {
  it("keeps GL on a fast device after the first window", () => {
    const { state, actions } = feed(watchdogStart(), 16.7, 2500);
    expect(actions).toEqual(["ok"]);
    expect(state.phase).toBe("ok");
  });

  it("lowers the pixel ratio when the first window is slow, then keeps GL if that helps", () => {
    let r = feed(watchdogStart(), 30, 2200);
    expect(r.actions).toEqual(["lower-dpr"]);
    expect(r.state.phase).toBe("second");
    r = feed(r.state, 18, 2200);
    expect(r.actions).toEqual(["ok"]);
  });

  it("falls back to the SVG when both windows are slow", () => {
    const r = feed(watchdogStart(), 40, 5000);
    expect(r.actions).toEqual(["lower-dpr", "fallback"]);
    expect(r.state.phase).toBe("fallback");
    // and then stays quiet
    expect(watchdogStep(r.state, 40).action).toBe("none");
  });

  it("decides at the 24 ms budget", () => {
    expect(feed(watchdogStart(), WATCHDOG.budgetMs, 2500).actions).toEqual(["ok"]);
    expect(feed(watchdogStart(), WATCHDOG.budgetMs + 1, 2500).actions).toEqual(["lower-dpr"]);
  });

  it("counts very slow frames rather than treating them as hitches", () => {
    expect(feed(watchdogStart(), 400, 6000).actions).toEqual(["lower-dpr", "fallback"]);
  });

  it("ignores warm-up frames and pauses", () => {
    let s = watchdogStart();
    // shader compile on the first frames, then a tab switch: none of it counts
    for (const ms of [400, 300, 200, 5000]) s = watchdogStep(s, ms).state;
    expect(s.frames).toBe(0);
    expect(feed(s, 16, 2500).actions).toEqual(["ok"]);
  });
});

describe("pixel ratio", () => {
  it("caps at 2, and 1.5 below 760px wide", () => {
    expect(pixelRatioFor(3, 1440)).toBe(2);
    expect(pixelRatioFor(3, 390)).toBe(1.5);
    expect(pixelRatioFor(1, 390)).toBe(1);
    expect(pixelRatioFor(1.25, 1440)).toBe(1.25);
  });
});
