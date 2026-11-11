import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { BACKSTOP_PROGRAM_ID, PM_AMM_PROGRAM_ID } from "./constants";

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

export const vaultPda = (programId = BACKSTOP_PROGRAM_ID) =>
  PublicKey.findProgramAddressSync([Buffer.from("vault")], programId)[0];

/** `VaultAuthority`: owns the vault USDC, locked shares and per-market YES/NO accounts; signs pm-AMM LP CPIs. */
export const vaultAuthorityPda = (programId = BACKSTOP_PROGRAM_ID) =>
  PublicKey.findProgramAddressSync([Buffer.from("vault_authority")], programId)[0];

export const shareMintPda = (programId = BACKSTOP_PROGRAM_ID) =>
  PublicKey.findProgramAddressSync([Buffer.from("share_mint")], programId)[0];

export const allocationPda = (pmMarket: PublicKey, programId = BACKSTOP_PROGRAM_ID) =>
  PublicKey.findProgramAddressSync([Buffer.from("alloc"), pmMarket.toBuffer()], programId)[0];

export const vaultUsdcAta = (collateralMint: PublicKey, programId = BACKSTOP_PROGRAM_ID) =>
  getAssociatedTokenAddressSync(collateralMint, vaultAuthorityPda(programId), true);

export const lockedSharesAta = (programId = BACKSTOP_PROGRAM_ID) =>
  getAssociatedTokenAddressSync(shareMintPda(programId), vaultAuthorityPda(programId), true);

/** pm-AMM `LpPosition` held by the vault for a market. */
export const vaultLpPosition = (pmMarket: PublicKey, programId = BACKSTOP_PROGRAM_ID) =>
  PublicKey.findProgramAddressSync(
    [Buffer.from("lp"), pmMarket.toBuffer(), vaultAuthorityPda(programId).toBuffer()],
    PM_AMM_PROGRAM_ID,
  )[0];

/** `PayoutAuthority`: delegate on holders' YES (set at purchase) and owner of the YES the vault buys at the touch. */
export const payoutAuthorityPda = (programId = BACKSTOP_PROGRAM_ID) =>
  PublicKey.findProgramAddressSync([Buffer.from("payout_authority")], programId)[0];

/** `RiskState`: reserve, allocation cap, deposit cap and payout counters. */
export const riskPda = (programId = BACKSTOP_PROGRAM_ID) =>
  PublicKey.findProgramAddressSync([Buffer.from("risk")], programId)[0];

/** Per-market record of YES the vault bought at the touch. */
export const payoutLedgerPda = (pmMarket: PublicKey, programId = BACKSTOP_PROGRAM_ID) =>
  PublicKey.findProgramAddressSync([Buffer.from("payout"), pmMarket.toBuffer()], programId)[0];
