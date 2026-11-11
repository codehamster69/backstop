export const PACKAGE_NAME = "@backstop/sdk";

export { BackstopClient } from "./client";
export { postAndRecordTouch, postAndCreateTouchMarket, runPostAndCreate } from "./pyth";
export { KeypairWallet, readOnlyWallet } from "./wallet";
export {
  BACKSTOP_IDL,
  BACKSTOP_PROGRAM_ID,
  PM_AMM_PROGRAM_ID,
  PYTH_RECEIVER_PROGRAM_ID,
  PROTOCOL_DAO,
  USDC_MINTS,
  PYTH_FEED_HEX,
  feedIdFor,
  assetForFeed,
} from "./constants";
export {
  configPda,
  marketAuthorityPda,
  touchMarketPda,
  authorityUsdcAta,
  vaultPda,
  vaultAuthorityPda,
  shareMintPda,
  allocationPda,
  vaultUsdcAta,
  lockedSharesAta,
  vaultLpPosition,
  payoutAuthorityPda,
  riskPda,
  payoutLedgerPda,
} from "./pda";
export {
  decodeConfig,
  decodeTouchMarket,
  decodeVault,
  decodeAllocation,
  decodeRisk,
  decodePayoutLedger,
  type RiskAccount,
  type PayoutLedgerAccount,
  type VaultAccount,
  type AllocationAccount,
  type ConfigAccount,
  type TouchMarketAccount,
} from "./accounts";
export { poolAt, poolPrice, poolDepth, yesForUsdc, usdcForYes, maxYesFillable, usdcForSellingYes, type Pool } from "./curve";
export type {
  AnchorWallet,
  ClientOptions,
  BuyCoverOptions,
  CoverPosition,
  CreateTouchMarketParams,
  CreateTouchMarketIx,
  PaidCover,
  PayoutStatus,
  VaultView,
} from "./types";
