import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { BACKSTOP_PROGRAM_ID } from "./constants";

export const configPda = (programId = BACKSTOP_PROGRAM_ID) =>
  PublicKey.findProgramAddressSync([Buffer.from("config")], programId)[0];

/** `MarketAuthority`: market.authority of every Backstop market; owns the creator-fee ATA. */
export const marketAuthorityPda = (programId = BACKSTOP_PROGRAM_ID) =>
  PublicKey.findProgramAddressSync([Buffer.from("authority")], programId)[0];

export const touchMarketPda = (pmMarket: PublicKey, programId = BACKSTOP_PROGRAM_ID) =>
  PublicKey.findProgramAddressSync([Buffer.from("touch"), pmMarket.toBuffer()], programId)[0];

/** The authority's USDC ATA that collects the creator half of the pm-AMM swap fee. */
export const authorityUsdcAta = (collateralMint: PublicKey, programId = BACKSTOP_PROGRAM_ID) =>
  getAssociatedTokenAddressSync(collateralMint, marketAuthorityPda(programId), true);
