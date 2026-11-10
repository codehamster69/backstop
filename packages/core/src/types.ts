// Shared types, exactly as in docs/SPEC.md section 5.

export type Asset = "SOL" | "BTC" | "ETH";
export type Direction = "down" | "up";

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

export interface TouchMarketView {
  address: string; // TouchMarket PDA
  pmMarket: string;
  asset: Asset;
  direction: Direction;
  barrier: number; // USD
  startTs: number;
  endTs: number;
  touched: boolean;
  resolved: boolean;
  yesPrice: number; // 0..1 from the pm-AMM pool
  liquidityUsd: number;
  touchPrice?: number; // USD price of the Pyth update that recorded the touch
  touchTime?: number; // unix seconds of that update
}

export interface CoverQuote {
  market: TouchMarketView;
  tokens: number; // YES tokens bought = USDC paid out on a touch
  premiumUsd: number; // total USDC in, fee included
  avgPrice: number;
  priceImpact: number;
}
