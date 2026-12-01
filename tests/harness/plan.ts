// Plan module helpers (HW04, SPEC 4.2b): PDAs, instruction builders over the IDL, decoding.
import type { TestSvm as LiteSVM } from "./svm";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PM_AMM_ID, pmMarketAccounts } from "./index";
import { BACKSTOP_ID, PROTOCOL_DAO, ata, configPda, i64le, marketAuthorityPda, touchMarketPda, u16le, u64le, u8 } from "./backstop";
import { idlIx, payoutAuthorityPda, payoutLedgerPda, riskPda, vaultAuthorityPda, vaultPda, vaultUsdc } from "./vault";

export const planPda = (owner: PublicKey, feedId: Buffer, direction: number) =>
  PublicKey.findProgramAddressSync([Buffer.from("plan"), owner.toBuffer(), feedId, Buffer.from([direction])], BACKSTOP_ID)[0];
export const planAuthorityPda = () => PublicKey.findProgramAddressSync([Buffer.from("plan_authority")], BACKSTOP_ID)[0];

const programs = {
  system_program: SystemProgram.programId,
  token_program: TOKEN_PROGRAM_ID,
  associated_token_program: ASSOCIATED_TOKEN_PROGRAM_ID,
  pm_amm_program: PM_AMM_ID,
};

export interface PlanTerms {
  distanceBps: number;
  distanceTolBps: number;
  coverUsdc: bigint;
  maxPremiumUsdc: bigint;
  maxPriceBps: number;
  endTs: bigint;
}

const terms = (t: PlanTerms) =>
  Buffer.concat([u16le(t.distanceBps), u16le(t.distanceTolBps), u64le(t.coverUsdc), u64le(t.maxPremiumUsdc), u16le(t.maxPriceBps), i64le(t.endTs)]);

export function openPlanIx(p: { owner: PublicKey; usdc: PublicKey; feedId: Buffer; direction: number; terms: PlanTerms }) {
  const plan = planPda(p.owner, p.feedId, p.direction);
  return idlIx(
    "open_plan",
    { ...programs, owner: p.owner, config: configPda(), plan, plan_usdc: ata(p.usdc, plan), collateral_mint: p.usdc },
    Buffer.concat([p.feedId, u8(p.direction), terms(p.terms)]),
  );
}

export const updatePlanIx = (p: { owner: PublicKey; plan: PublicKey; terms: PlanTerms }) =>
  idlIx("update_plan", { owner: p.owner, plan: p.plan }, terms(p.terms));
export const closePlanIx = (p: { owner: PublicKey; plan: PublicKey }) => idlIx("close_plan", { owner: p.owner, plan: p.plan });

export function renewCoverIx(p: {
  caller: PublicKey;
  plan: PublicKey;
  ownerUsdc: PublicKey;
  usdc: PublicKey;
  marketId: bigint;
  priceUpdate: PublicKey;
  amountIn: bigint;
}) {
  const a = pmMarketAccounts(p.marketId);
  return idlIx(
    "renew_cover",
    {
      ...programs,
      caller: p.caller,
      plan: p.plan,
      owner_usdc: p.ownerUsdc,
      plan_authority: planAuthorityPda(),
      plan_usdc: ata(p.usdc, p.plan),
      plan_yes: ata(a.yesMint, p.plan),
      plan_no: ata(a.noMint, p.plan),
      config: configPda(),
      touch_market: touchMarketPda(a.market),
      pm_market: a.market,
      collateral_mint: p.usdc,
      yes_mint: a.yesMint,
      no_mint: a.noMint,
      pm_vault: a.vault,
      dao_usdc: ata(p.usdc, PROTOCOL_DAO),
      market_authority: marketAuthorityPda(),
      creator_usdc: ata(p.usdc, marketAuthorityPda()),
      price_update: p.priceUpdate,
    },
    u64le(p.amountIn),
  );
}

export function payoutPlanIx(p: { caller: PublicKey; plan: PublicKey; owner: PublicKey; usdc: PublicKey; marketId: bigint; amount: bigint }) {
  const a = pmMarketAccounts(p.marketId);
  const pa = payoutAuthorityPda();
  return idlIx(
    "payout_plan",
    {
      ...programs,
      caller: p.caller,
      plan: p.plan,
      owner: p.owner,
      plan_yes: ata(a.yesMint, p.plan),
      owner_usdc: ata(p.usdc, p.owner),
      config: configPda(),
      vault: vaultPda(),
      risk: riskPda(),
      vault_authority: vaultAuthorityPda(),
      vault_usdc: vaultUsdc(p.usdc),
      touch_market: touchMarketPda(a.market),
      pm_market: a.market,
      yes_mint: a.yesMint,
      collateral_mint: p.usdc,
      payout_authority: pa,
      payout_yes: ata(a.yesMint, pa),
      payout_ledger: payoutLedgerPda(a.market),
    },
    u64le(p.amount),
  );
}

export function releaseCoverIx(p: { owner: PublicKey; plan: PublicKey; marketId: bigint }) {
  const a = pmMarketAccounts(p.marketId);
  return idlIx("release_cover", {
    ...programs,
    owner: p.owner,
    plan: p.plan,
    yes_mint: a.yesMint,
    plan_yes: ata(a.yesMint, p.plan),
    owner_yes: ata(a.yesMint, p.owner),
  });
}

export interface PlanData extends PlanTerms {
  owner: PublicKey;
  feedId: Buffer;
  direction: number;
  active: boolean;
  lastMarket: PublicKey;
  lastEndTs: bigint;
  renewals: number;
  totalPremium: bigint;
  totalCover: bigint;
  createdTs: bigint;
}

export function fetchPlan(svm: LiteSVM, addr: PublicKey): PlanData {
  const acc = svm.getAccount(addr);
  if (!acc) throw new Error(`plan ${addr.toBase58()} missing`);
  const d = Buffer.from(acc.data);
  let o = 8;
  const pk = () => { const v = new PublicKey(d.subarray(o, o + 32)); o += 32; return v; };
  const owner = pk();
  const feedId = Buffer.from(d.subarray(o, o + 32)); o += 32;
  const direction = d[o]!; o += 1;
  const distanceBps = d.readUInt16LE(o); o += 2;
  const distanceTolBps = d.readUInt16LE(o); o += 2;
  const coverUsdc = d.readBigUInt64LE(o); o += 8;
  const maxPremiumUsdc = d.readBigUInt64LE(o); o += 8;
  const maxPriceBps = d.readUInt16LE(o); o += 2;
  const endTs = d.readBigInt64LE(o); o += 8;
  const active = d[o] === 1; o += 1;
  const lastMarket = pk();
  const lastEndTs = d.readBigInt64LE(o); o += 8;
  const renewals = d.readUInt32LE(o); o += 4;
  const totalPremium = d.readBigUInt64LE(o); o += 8;
  const totalCover = d.readBigUInt64LE(o); o += 8;
  const createdTs = d.readBigInt64LE(o);
  return { owner, feedId, direction, distanceBps, distanceTolBps, coverUsdc, maxPremiumUsdc, maxPriceBps, endTs, active, lastMarket, lastEndTs, renewals, totalPremium, totalCover, createdTs };
}
