// Vault module helpers: instruction builders driven by the generated IDL (account order,
// writable and signer flags come from it), PDAs and account decoding.
import type { TestSvm as LiteSVM } from "./svm";
import { PublicKey, SystemProgram, TransactionInstruction } from "@solana/web3.js";
import { ASSOCIATED_TOKEN_PROGRAM_ID, MintLayout, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PM_AMM_ID, pmMarketAccounts } from "./index";
import { BACKSTOP_ID, BACKSTOP_IDL, ata, configPda, touchMarketPda, u64le } from "./backstop";

export const vaultPda = () => PublicKey.findProgramAddressSync([Buffer.from("vault")], BACKSTOP_ID)[0];
export const vaultAuthorityPda = () => PublicKey.findProgramAddressSync([Buffer.from("vault_authority")], BACKSTOP_ID)[0];
export const shareMintPda = () => PublicKey.findProgramAddressSync([Buffer.from("share_mint")], BACKSTOP_ID)[0];
export const allocationPda = (pmMarket: PublicKey) =>
  PublicKey.findProgramAddressSync([Buffer.from("alloc"), pmMarket.toBuffer()], BACKSTOP_ID)[0];
export const vaultUsdc = (usdc: PublicKey) => ata(usdc, vaultAuthorityPda());
export const lockedShares = () => ata(shareMintPda(), vaultAuthorityPda());
export const pmLpPosition = (pmMarket: PublicKey, owner: PublicKey) =>
  PublicKey.findProgramAddressSync([Buffer.from("lp"), pmMarket.toBuffer(), owner.toBuffer()], PM_AMM_ID)[0];

interface IdlAccount {
  name: string;
  writable?: boolean;
  signer?: boolean;
}

/** Builds a backstop instruction from the IDL; every account must be named in `accounts`. */
export function idlIx(name: string, accounts: Record<string, PublicKey>, args: Buffer = Buffer.alloc(0)) {
  const ix = BACKSTOP_IDL.instructions.find((i: { name: string }) => i.name === name);
  if (!ix) throw new Error(`${name} not in backstop IDL`);
  const keys = (ix.accounts as IdlAccount[]).map((a) => {
    const pubkey = accounts[a.name];
    if (!pubkey) throw new Error(`${name}: missing account ${a.name}`);
    return { pubkey, isSigner: !!a.signer, isWritable: !!a.writable };
  });
  return new TransactionInstruction({ programId: BACKSTOP_ID, keys, data: Buffer.concat([Buffer.from(ix.discriminator), args]) });
}

const programs = {
  system_program: SystemProgram.programId,
  token_program: TOKEN_PROGRAM_ID,
  associated_token_program: ASSOCIATED_TOKEN_PROGRAM_ID,
  pm_amm_program: PM_AMM_ID,
};

export function initVaultIx(p: { admin: PublicKey; usdc: PublicKey }) {
  return idlIx("init_vault", {
    ...programs,
    admin: p.admin,
    config: configPda(),
    vault: vaultPda(),
    vault_authority: vaultAuthorityPda(),
    collateral_mint: p.usdc,
    share_mint: shareMintPda(),
    vault_usdc: vaultUsdc(p.usdc),
    locked_shares: lockedShares(),
  });
}

export function vaultDepositIx(p: { user: PublicKey; usdc: PublicKey; userUsdc: PublicKey; amount: bigint }) {
  return idlIx(
    "deposit",
    {
      ...programs,
      user: p.user,
      vault: vaultPda(),
      vault_authority: vaultAuthorityPda(),
      vault_usdc: vaultUsdc(p.usdc),
      share_mint: shareMintPda(),
      user_usdc: p.userUsdc,
      user_shares: ata(shareMintPda(), p.user),
      locked_shares: lockedShares(),
    },
    u64le(p.amount),
  );
}

export function vaultWithdrawIx(p: { user: PublicKey; usdc: PublicKey; userUsdc: PublicKey; shares: bigint }) {
  return idlIx(
    "withdraw",
    {
      ...programs,
      user: p.user,
      vault: vaultPda(),
      vault_authority: vaultAuthorityPda(),
      vault_usdc: vaultUsdc(p.usdc),
      share_mint: shareMintPda(),
      user_shares: ata(shareMintPda(), p.user),
      user_usdc: p.userUsdc,
    },
    u64le(p.shares),
  );
}

export function startEpochIx(p: { keeper: PublicKey; usdc: PublicKey }) {
  return idlIx("start_epoch", { keeper: p.keeper, config: configPda(), vault: vaultPda(), vault_usdc: vaultUsdc(p.usdc), share_mint: shareMintPda() });
}

export function endEpochIx(p: { usdc: PublicKey }) {
  return idlIx("end_epoch", { vault: vaultPda(), vault_usdc: vaultUsdc(p.usdc), share_mint: shareMintPda() });
}

export function allocateIx(p: { keeper: PublicKey; usdc: PublicKey; marketId: bigint; amount: bigint }) {
  const a = pmMarketAccounts(p.marketId);
  const auth = vaultAuthorityPda();
  return idlIx(
    "allocate",
    {
      ...programs,
      keeper: p.keeper,
      config: configPda(),
      vault: vaultPda(),
      vault_authority: auth,
      vault_usdc: vaultUsdc(p.usdc),
      touch_market: touchMarketPda(a.market),
      allocation: allocationPda(a.market),
      pm_market: a.market,
      collateral_mint: p.usdc,
      pm_vault: a.vault,
      lp_position: pmLpPosition(a.market, auth),
      yes_mint: a.yesMint,
      no_mint: a.noMint,
      vault_yes: ata(a.yesMint, auth),
      vault_no: ata(a.noMint, auth),
    },
    u64le(p.amount),
  );
}

export function settleIx(p: { usdc: PublicKey; marketId: bigint }) {
  const a = pmMarketAccounts(p.marketId);
  const auth = vaultAuthorityPda();
  return idlIx("settle", {
    ...programs,
    vault: vaultPda(),
    vault_authority: auth,
    allocation: allocationPda(a.market),
    pm_market: a.market,
    collateral_mint: p.usdc,
    yes_mint: a.yesMint,
    no_mint: a.noMint,
    pm_vault: a.vault,
    lp_position: pmLpPosition(a.market, auth),
    vault_yes: ata(a.yesMint, auth),
    vault_no: ata(a.noMint, auth),
    vault_usdc: vaultUsdc(p.usdc),
  });
}

export interface VaultData {
  state: number;
  epoch: bigint;
  activeAllocations: number;
  shareMint: PublicKey;
  usdcAccount: PublicKey;
}

function disc(name: string): Buffer {
  const a = BACKSTOP_IDL.accounts.find((i: { name: string }) => i.name === name);
  return Buffer.from(a.discriminator);
}

export function fetchVault(svm: LiteSVM): VaultData {
  const acc = svm.getAccount(vaultPda());
  if (!acc) throw new Error("vault not found");
  const d = Buffer.from(acc.data);
  if (!d.subarray(0, 8).equals(disc("Vault"))) throw new Error("not a Vault");
  return {
    state: d.readUInt8(8),
    epoch: d.readBigUInt64LE(9),
    activeAllocations: d.readUInt16LE(17),
    shareMint: new PublicKey(d.subarray(19, 51)),
    usdcAccount: new PublicKey(d.subarray(51, 83)),
  };
}

export function fetchAllocation(svm: LiteSVM, pmMarket: PublicKey) {
  const acc = svm.getAccount(allocationPda(pmMarket));
  if (!acc) return null;
  const d = Buffer.from(acc.data);
  if (!d.subarray(0, 8).equals(disc("Allocation"))) throw new Error("not an Allocation");
  return { pmMarket: new PublicKey(d.subarray(8, 40)), amount: d.readBigUInt64LE(40), settled: d.readUInt8(48) === 1 };
}

export function shareSupply(svm: LiteSVM): bigint {
  const acc = svm.getAccount(shareMintPda());
  if (!acc) throw new Error("share mint not found");
  return MintLayout.decode(Buffer.from(acc.data)).supply;
}
