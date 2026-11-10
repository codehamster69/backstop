export const VOL_FLOOR = 0.3;
export const VOL_CAP = 2.0;
const HOURS_PER_YEAR = 24 * 365;

/** Annualised volatility from hourly closes (log returns), clamped to [0.3, 2.0]. Falls back to 0.8. */
export function realizedVol(hourlyCloses: number[]): number {
  const closes = hourlyCloses.filter((c) => c > 0 && Number.isFinite(c));
  if (closes.length < 24) return 0.8;
  const rets: number[] = [];
  for (let i = 1; i < closes.length; i++) rets.push(Math.log(closes[i]! / closes[i - 1]!));
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1);
  const sigma = Math.sqrt(variance * HOURS_PER_YEAR);
  return Math.min(VOL_CAP, Math.max(VOL_FLOOR, sigma));
}
