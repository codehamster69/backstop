import { PublicKey } from "@solana/web3.js";
import type { Asset } from "@backstop/core";
import idl from "./idl/backstop.json";

export const BACKSTOP_IDL = idl;
/** Program id baked into the IDL (devnet). Pass `opts.programId` to override. */
export const BACKSTOP_PROGRAM_ID = new PublicKey(idl.address);
export const PM_AMM_PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
export const PYTH_RECEIVER_PROGRAM_ID = new PublicKey("rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ");
export const TOKEN_METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
/** pm-AMM `PROTOCOL_DAO`, verified against @pm-amm/sdk 0.2.0 (SPEC section 2). */
export const PROTOCOL_DAO = new PublicKey("4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph");

/** Collateral per cluster. On devnet this is pm-AMM's mock USDC; `fetchConfig().collateralMint` is authoritative. */
export const USDC_MINTS = {
  devnet: new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ"),
  "mainnet-beta": new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"),
} as const;

/** Pyth feed ids (hex, no 0x prefix) by asset, SPEC section 2. */
export const PYTH_FEED_HEX: Record<Asset, string> = {
  SOL: "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
  BTC: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
  ETH: "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace",
};

export const feedIdFor = (asset: Asset): Buffer => Buffer.from(PYTH_FEED_HEX[asset], "hex");

export function assetForFeed(feedId: Uint8Array | number[]): Asset | null {
  const hex = Buffer.from(feedId).toString("hex");
  for (const [asset, h] of Object.entries(PYTH_FEED_HEX)) if (h === hex) return asset as Asset;
  return null;
}

export const USDC_DECIMALS = 6;
export const USDC_UNIT = 1_000_000;
export const E8 = 100_000_000;
/** pm-AMM swap fee on the USDC leg (bps). */
export const SWAP_FEE_BPS = 200;
export const DIRECTION_DOWN = 0;
export const DIRECTION_UP = 1;
