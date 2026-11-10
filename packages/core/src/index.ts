export const PACKAGE_NAME = "@backstop/core";

export type {
  Asset,
  Direction,
  PerpPosition,
  TouchMarketView,
  CoverQuote,
} from "./types";

export {
  erfc,
  Phi,
  touchProbability,
  seedPriceBps,
  barrierLadder,
  selectCoverMarket,
  coverTokens,
  marketName,
} from "./math";
