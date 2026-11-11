export const PACKAGE_NAME = "@backstop/sdk";

export { BackstopClient } from "./client";
export { postAndRecordTouch } from "./pyth";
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
} from "./pda";
export {
  decodeConfig,
  decodeTouchMarket,
  decodeVault,
  decodeAllocation,
  type VaultAccount,
  type AllocationAccount,
  type ConfigAccount,
  type TouchMarketAccount,
} from "./accounts";
export { poolAt, poolPrice, poolDepth, yesForUsdc, usdcForYes, maxYesFillable, usdcForSellingYes, type Pool } from "./curve";
export type {
  AnchorWallet,
  ClientOptions,
  CoverPosition,
  CreateTouchMarketParams,
  VaultView,
} from "./types";
