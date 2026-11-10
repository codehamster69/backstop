// Structurally identical to the SPEC section 5 types in @backstop/core.
// Swap these for `import type { ... } from "@backstop/core"` once WP02 lands.
export type Asset = "SOL" | "BTC" | "ETH";

export interface PerpPosition {
  venue: "jupiter" | "manual";
  asset: Asset;
  side: "long" | "short";
  sizeUsd: number; // notional
  collateralUsd: number;
  entryPrice: number;
  liqPrice: number;
  leverage: number;
}

export interface GetPerpPositionsOptions {
  rpcUrl: string;
  /** Injectable for tests; defaults to global fetch. */
  fetch?: typeof fetch;
}
