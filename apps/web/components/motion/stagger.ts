/** Pure helpers shared by the motion primitives (unit tested). */

export const STAGGER_MS = 60;
export const REVEAL_CAP = 8;
export const ARRIVE_STAGGER_MS = 20;
export const ARRIVE_CAP = 12;

/**
 * Delay in ms for child `index` of a staggered group.
 * The first `cap` children arrive `step` ms apart; every later child arrives together with the last staggered one.
 */
export function staggerDelay(index: number, step = STAGGER_MS, cap = REVEAL_CAP): number {
  if (index <= 0) return 0;
  return Math.min(index, cap - 1) * step;
}

/** True when a live number should flash: only after first render, and only when the value really changed. */
export function shouldTick(prev: string | number | undefined, next: string | number): boolean {
  return prev !== undefined && prev !== next;
}
