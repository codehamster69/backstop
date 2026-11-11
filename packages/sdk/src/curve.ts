// Pool math on top of @pm-amm/sdk/math. All values are raw 6-decimal units (micro USDC / micro
// tokens) as numbers. We do not re-derive the pm-AMM curve; the only thing added here is the
// time-decayed liquidity (L_eff = L0 * sqrt(seconds remaining), verified against on-chain
// prices) and the inverse of `estimateSwapOutput` for selling.
import { capitalPhi, estimateSwapOutput, i80f48ToNumber, phi, phiInv, poolValue, priceFromReserves } from "@pm-amm/sdk/math";
import { SWAP_FEE_BPS } from "./constants";

export interface Pool {
  reserveYes: number;
  reserveNo: number;
  lEff: number;
}

interface PmMarketLike {
  reserveYes: unknown;
  reserveNo: unknown;
  lZero: unknown;
  endTs: { toNumber(): number };
  lastAccrualTs?: { toNumber(): number };
  resolved: boolean;
  winningSide: number;
}

/** Pool state at `now` (unix seconds), or null when the market has no liquidity or has ended. */
export function poolAt(m: PmMarketLike, now: number): Pool | null {
  const remaining = m.endTs.toNumber() - now;
  const lZero = i80f48ToNumber(m.lZero as never);
  if (m.resolved || remaining <= 0 || !(lZero > 0)) return null;
  const reserveYes = i80f48ToNumber(m.reserveYes as never);
  const reserveNo = i80f48ToNumber(m.reserveNo as never);
  const lEff = lZero * Math.sqrt(remaining);
  // The stored reserves are only on the curve for L_eff at `lastAccrualTs`; pm-AMM re-accrues them
  // (keeping the price) at the next swap. Quote against the accrued state, not the stale one.
  const lastRemaining = m.lastAccrualTs ? m.endTs.toNumber() - m.lastAccrualTs.toNumber() : remaining;
  if (lastRemaining > remaining && lastRemaining > 0) {
    const price = priceFromReserves(reserveYes, reserveNo, lZero * Math.sqrt(lastRemaining));
    if (price > 0 && price < 1) {
      const u = phiInv(price);
      const y = lEff * (u * capitalPhi(u) + phi(u));
      return { reserveYes: y - lEff * u, reserveNo: y, lEff };
    }
  }
  return { reserveYes, reserveNo, lEff };
}

export const poolPrice = (p: Pool) => priceFromReserves(p.reserveYes, p.reserveNo, p.lEff);
/** Pool value in raw units, V(P) = L_eff * phi(Phi^-1(P)). */
export const poolDepth = (p: Pool) => poolValue(poolPrice(p), p.lEff);

const MAX_PRICE_AFTER = 0.99;
const afterFee = (amountIn: number) => Math.floor((amountIn * (10_000 - SWAP_FEE_BPS)) / 10_000);

/** YES tokens (raw) received for `usdcIn` raw USDC, 2% fee included. */
export function yesForUsdc(p: Pool, usdcIn: number) {
  const net = afterFee(usdcIn);
  const est = estimateSwapOutput(p.reserveYes, p.reserveNo, p.lEff, net, "yes");
  return { tokens: est.output, priceImpact: est.priceImpact, priceAfter: est.priceAfter };
}

/**
 * Smallest raw USDC `amountIn` whose YES output is at least `tokensRaw`, by binary search over
 * the pm-AMM SDK's swap estimate. Returns null if the pool cannot supply that many tokens.
 */
export function usdcForYes(p: Pool, tokensRaw: number) {
  // A YES token is worth at most 1 USDC, so tokens / 0.98 USDC always buys enough if the pool can.
  let hi = Math.ceil((tokensRaw * 10_000) / (10_000 - SWAP_FEE_BPS)) + 2;
  if (yesForUsdc(p, hi).tokens < tokensRaw) return null;
  let lo = 0;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (yesForUsdc(p, mid).tokens >= tokensRaw) hi = mid;
    else lo = mid;
  }
  // The curve estimate has no natural limit (it keeps minting at a price of 1), so treat a trade
  // that would push YES past 99% as more than the pool can fill.
  const res = { amountIn: hi, ...yesForUsdc(p, hi) };
  return res.priceAfter > MAX_PRICE_AFTER ? null : res;
}

/**
 * Largest whole-USDC amount of YES tokens (raw units in, raw units out) the pool can fill right
 * now, using the same limits as `usdcForYes`. Bisects over `usdcForYes`; returns 0 when nothing fits.
 */
export function maxYesFillable(p: Pool, capRaw: number): number {
  if (!(capRaw > 0)) return 0;
  if (usdcForYes(p, capRaw)) return capRaw;
  let lo = 0;
  let hi = capRaw;
  for (let i = 0; i < 40 && hi - lo > 1_000; i++) {
    const mid = Math.floor((lo + hi) / 2);
    if (usdcForYes(p, mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

// Inverse curve helpers (same parametrisation as the SDK's estimate: y = L(u Phi(u) + phi(u)),
// x = y - L u).
function xOnCurve(y: number, lEff: number): number {
  let lo = -6;
  let hi = 6;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const yMid = lEff * (mid * capitalPhi(mid) + phi(mid));
    if (yMid < y) lo = mid;
    else hi = mid;
  }
  const u = (lo + hi) / 2;
  return lEff * (u * capitalPhi(u) + phi(u) - u);
}

/** Raw USDC received (2% fee taken off the output) for selling `tokensRaw` YES into the pool. */
export function usdcForSellingYes(p: Pool, tokensRaw: number): number {
  // Selling a YES tokens for d USDC moves the reserves to (x + a - d, y - d), which must stay on the curve.
  const g = (d: number) => p.reserveYes + tokensRaw - d - xOnCurve(p.reserveNo - d, p.lEff);
  let lo = 0;
  let hi = Math.min(tokensRaw, p.reserveNo);
  if (g(hi) > 0) return Math.floor(afterFee(hi));
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (g(mid) > 0) lo = mid;
    else hi = mid;
  }
  return afterFee((lo + hi) / 2);
}
