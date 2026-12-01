// "Keep me covered" plan client (HW04, SPEC 4.2b). Human units in, human units out; raw units
// stay inside this file. Free functions over a `BackstopClient` so the client class stays as is.
import { BN, BorshAccountsCoder, EventParser } from "@anchor-lang/core";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  AccountLayout,
  TOKEN_PROGRAM_ID,
  createApproveInstruction,
  createRevokeInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { ComputeBudgetProgram, PublicKey, SystemProgram, type TransactionInstruction } from "@solana/web3.js";
import type { Asset, Direction, TouchMarketView } from "@backstop/core";
import bs58 from "bs58";
import { accountDiscriminator, camelize } from "./accounts";
import type { BackstopClient } from "./client";
import { BACKSTOP_IDL, BACKSTOP_PROGRAM_ID, DIRECTION_DOWN, DIRECTION_UP, PM_AMM_PROGRAM_ID, PROTOCOL_DAO, USDC_UNIT, assetForFeed, feedIdFor } from "./constants";
import { usdcForYes, yesForUsdc } from "./curve";
import {
  configPda,
  marketAuthorityPda,
  payoutAuthorityPda,
  payoutLedgerPda,
  riskPda,
  touchMarketPda,
  vaultAuthorityPda,
  vaultPda,
  vaultUsdcAta,
} from "./pda";

export const DAY_SECS = 86_400;
/** Daily markets expire at 08:00 UTC. */
export const DAILY_GRID_OFFSET_SECS = 8 * 3_600;
/** A renewal's YES must land within this share of the plan's cover (on-chain `PLAN_COVER_SLACK_BPS`). */
export const PLAN_COVER_SLACK = 0.02;
/** Headroom the app puts on the quoted price when it sets `maxPrice` (SECURITY.md H8). */
export const PLAN_PRICE_HEADROOM = 1.25;
export const CU_RENEW = 1_400_000;
const CU_PAYOUT = 400_000;

const dirByte = (d: Direction) => (d === "down" ? DIRECTION_DOWN : DIRECTION_UP);
const raw = (usd: number) => BigInt(Math.round(usd * USDC_UNIT));
const usd = (v: bigint | number) => Number(v) / USDC_UNIT;

export const planPda = (owner: PublicKey, asset: Asset, direction: Direction, programId = BACKSTOP_PROGRAM_ID) =>
  PublicKey.findProgramAddressSync(
    [Buffer.from("plan"), owner.toBuffer(), feedIdFor(asset), Buffer.from([dirByte(direction)])],
    programId,
  )[0];

/** `PlanAuthority`: the delegate on owners' USDC that renewals spend from. */
export const planAuthorityPda = (programId = BACKSTOP_PROGRAM_ID) =>
  PublicKey.findProgramAddressSync([Buffer.from("plan_authority")], programId)[0];

/** What the owner sets. Distances are fractions (0.1 = 10%), money in USD, price per YES in 0..1. */
export interface PlanTerms {
  distancePct: number;
  tolerancePct: number;
  coverUsd: number;
  maxPremiumUsd: number;
  maxPrice: number;
  endTs: number;
}

export interface PlanView extends PlanTerms {
  address: string;
  owner: string;
  asset: Asset;
  direction: Direction;
  active: boolean;
  lastMarket: string | null;
  lastEndTs: number;
  renewals: number;
  totalPremiumUsd: number;
  totalCoverUsd: number;
  createdTs: number;
}

let coder: BorshAccountsCoder | undefined;
export function decodeCoverPlan(address: PublicKey, data: Buffer | Uint8Array): PlanView | null {
  const a = camelize<Record<string, any>>((coder ??= new BorshAccountsCoder(BACKSTOP_IDL as never)).decode("CoverPlan", Buffer.from(data)));
  const asset = assetForFeed(a.feedId);
  if (!asset) return null;
  const last = new PublicKey(a.lastMarket);
  return {
    address: address.toBase58(),
    owner: new PublicKey(a.owner).toBase58(),
    asset,
    direction: a.direction === DIRECTION_DOWN ? "down" : "up",
    distancePct: a.distanceBps / 10_000,
    tolerancePct: a.distanceTolBps / 10_000,
    coverUsd: usd(BigInt(a.coverUsdc.toString())),
    maxPremiumUsd: usd(BigInt(a.maxPremiumUsdc.toString())),
    maxPrice: a.maxPriceBps / 10_000,
    endTs: Number(a.endTs.toString()),
    active: a.active,
    lastMarket: last.equals(PublicKey.default) ? null : last.toBase58(),
    lastEndTs: Number(a.lastEndTs.toString()),
    renewals: a.renewals,
    totalPremiumUsd: usd(BigInt(a.totalPremium.toString())),
    totalCoverUsd: usd(BigInt(a.totalCover.toString())),
    createdTs: Number(a.createdTs.toString()),
  };
}

/** Every plan, or one owner's (memcmp on `owner`, right after the discriminator). */
export async function fetchPlans(client: BackstopClient, owner?: PublicKey): Promise<PlanView[]> {
  const filters: any[] = [{ memcmp: { offset: 0, bytes: bs58.encode(accountDiscriminator("CoverPlan")) } }];
  if (owner) filters.push({ memcmp: { offset: 8, bytes: owner.toBase58() } });
  const rows = await client.connection.getProgramAccounts(client.programId, { commitment: "confirmed", filters });
  return rows
    .map((r) => decodeCoverPlan(r.pubkey, r.account.data))
    .filter((p): p is PlanView => p !== null)
    .sort((a, b) => b.createdTs - a.createdTs);
}

export async function fetchPlan(client: BackstopClient, address: PublicKey): Promise<PlanView | null> {
  const info = await client.connection.getAccountInfo(address, "confirmed");
  return info ? decodeCoverPlan(address, info.data) : null;
}

/** Next 08:00 UTC expiry strictly after `ts`. */
export const nextDailyExpiry = (ts: number) => {
  const base = Math.floor((ts - DAILY_GRID_OFFSET_SECS) / DAY_SECS) * DAY_SECS + DAILY_GRID_OFFSET_SECS;
  return base > ts ? base : base + DAY_SECS;
};

/** Renewals left from `now` to `endTs`: one per daily expiry in (now, endTs]. */
export function renewalsLeft(endTs: number, now: number): number {
  const first = nextDailyExpiry(now);
  return endTs < first ? 0 : Math.floor((endTs - first) / DAY_SECS) + 1;
}

/** The most a plan can still spend: max premium times renewals left. */
export const planBudgetUsd = (p: Pick<PlanTerms, "maxPremiumUsd" | "endTs">, now: number) => p.maxPremiumUsd * renewalsLeft(p.endTs, now);

/** Owner's USDC ATA and its current delegation to `PlanAuthority` (raw). */
export async function fetchPlanFunding(client: BackstopClient, owner: PublicKey) {
  const { collateralMint } = await client.fetchConfig();
  const ata = getAssociatedTokenAddressSync(collateralMint, owner, true);
  const info = await client.connection.getAccountInfo(ata, "confirmed");
  if (!info) return { ata, balanceUsd: 0, delegatedUsd: 0, delegatedToPlans: false };
  const a = AccountLayout.decode(info.data);
  const toUs = a.delegateOption === 1 && new PublicKey(a.delegate).equals(planAuthorityPda(client.programId));
  return { ata, balanceUsd: usd(a.amount), delegatedUsd: toUs ? usd(a.delegatedAmount) : 0, delegatedToPlans: toUs };
}

function termsArg(t: PlanTerms) {
  return {
    distanceBps: Math.round(t.distancePct * 10_000),
    distanceTolBps: Math.round(t.tolerancePct * 10_000),
    coverUsdc: new BN(raw(t.coverUsd).toString()),
    maxPremiumUsdc: new BN(raw(t.maxPremiumUsd).toString()),
    maxPriceBps: Math.round(t.maxPrice * 10_000),
    endTs: new BN(t.endTs),
  };
}

const methods = (client: BackstopClient): any => client.program.methods;

/**
 * `open_plan` (or `update_plan` when the plan exists) plus one `approve` of the wallet's USDC to
 * `PlanAuthority` for `approveUsd`: the whole budget across the wallet's active plans, since an
 * SPL account has one delegate and a new approve replaces the old amount.
 */
export async function openPlanInstructions(
  client: BackstopClient,
  p: PlanTerms & { asset: Asset; direction: Direction; approveUsd: number },
): Promise<TransactionInstruction[]> {
  const owner = client.wallet.publicKey;
  const { collateralMint } = await client.fetchConfig();
  const plan = planPda(owner, p.asset, p.direction, client.programId);
  const existing = await fetchPlan(client, plan);
  const ix: TransactionInstruction =
    existing?.active
      ? await methods(client).updatePlan(termsArg(p)).accountsPartial({ owner, plan }).instruction()
      : await methods(client)
          .openPlan([...feedIdFor(p.asset)], dirByte(p.direction), termsArg(p))
          .accountsPartial({
            owner,
            config: configPda(client.programId),
            plan,
            planUsdc: getAssociatedTokenAddressSync(collateralMint, plan, true),
            collateralMint,
            systemProgram: SystemProgram.programId,
            tokenProgram: TOKEN_PROGRAM_ID,
            associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          })
          .instruction();
  const ownerUsdc = getAssociatedTokenAddressSync(collateralMint, owner, true);
  return [ix, createApproveInstruction(ownerUsdc, planAuthorityPda(client.programId), owner, raw(p.approveUsd))];
}

export async function openPlan(client: BackstopClient, p: Parameters<typeof openPlanInstructions>[1]): Promise<string> {
  return client.sendTx(await openPlanInstructions(client, p));
}

/**
 * `close_plan`. With `approveUsd` the delegation is reset to that amount (the other plans'
 * budget); with 0 it is revoked.
 */
export async function closePlan(client: BackstopClient, plan: PublicKey, approveUsd = 0): Promise<string> {
  const owner = client.wallet.publicKey;
  const { collateralMint } = await client.fetchConfig();
  const ownerUsdc = getAssociatedTokenAddressSync(collateralMint, owner, true);
  const ix = await methods(client).closePlan().accountsPartial({ owner, plan }).instruction();
  const fund =
    approveUsd > 0
      ? createApproveInstruction(ownerUsdc, planAuthorityPda(client.programId), owner, raw(approveUsd))
      : createRevokeInstruction(ownerUsdc, owner);
  return client.sendTx([ix, fund]);
}

/** Owner: moves the plan's YES of one market to the wallet. */
export async function releaseCover(client: BackstopClient, plan: PublicKey, pmMarket: PublicKey): Promise<string> {
  const pm = await client.pm();
  const owner = client.wallet.publicKey;
  const yesMint = pm.yesMint(pmMarket);
  const ix = await methods(client)
    .releaseCover()
    .accountsPartial({
      owner,
      plan,
      yesMint,
      planYes: getAssociatedTokenAddressSync(yesMint, plan, true),
      ownerYes: getAssociatedTokenAddressSync(yesMint, owner, true),
      systemProgram: SystemProgram.programId,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
    })
    .instruction();
  return client.sendTx([ix]);
}

/** Distance of a market's barrier from `spot`, as a fraction (positive on the safe side). */
export const barrierDistance = (m: Pick<TouchMarketView, "direction" | "barrier">, spot: number) =>
  m.direction === "down" ? (spot - m.barrier) / spot : (m.barrier - spot) / spot;

/**
 * The market a renewal should buy now: same asset and side, the next 08:00 UTC expiry, not
 * touched, after the plan's last renewal and before its end, barrier distance inside the band,
 * closest to the plan's distance. Null when there is none (or the plan is done for today).
 */
export function pickRenewalMarket(plan: PlanView, markets: TouchMarketView[], spot: number, now: number): TouchMarketView | null {
  return renewalCandidates(plan, markets, spot, now)[0] ?? null;
}

/** Every market the plan may renew on now, closest to its distance first (the keeper falls back to the next when one is too shallow). */
export function renewalCandidates(plan: PlanView, markets: TouchMarketView[], spot: number, now: number): TouchMarketView[] {
  if (!plan.active) return [];
  const next = nextDailyExpiry(now);
  const fits: { m: TouchMarketView; off: number }[] = [];
  for (const m of markets) {
    if (m.asset !== plan.asset || m.direction !== plan.direction || m.touched || m.resolved) continue;
    if (m.endTs !== next || m.endTs <= plan.lastEndTs || m.endTs > plan.endTs) continue;
    const d = barrierDistance(m, spot);
    if (!(d > 0)) continue;
    // Leave a hair of room for the on-chain integer rounding.
    const off = Math.abs(d - plan.distancePct);
    if (off > plan.tolerancePct - 0.0002) continue;
    fits.push({ m, off });
  }
  return fits.sort((x, y) => x.off - y.off).map((x) => x.m);
}

/**
 * Premium for a renewal: the cheapest raw USDC that buys the plan's cover, or exactly the max
 * premium when that cannot buy it. Null when the pool cannot fill or the price cap would be hit.
 */
export async function sizeRenewal(client: BackstopClient, plan: PlanView, market: TouchMarketView): Promise<{ amountIn: bigint; tokens: number } | null> {
  const pool = await client.fetchPool(market);
  if (!pool) return null;
  const maxRaw = raw(plan.maxPremiumUsd);
  const q = usdcForYes(pool, Math.round(plan.coverUsd * USDC_UNIT));
  if (q && BigInt(q.amountIn) <= maxRaw) {
    if (q.amountIn / USDC_UNIT / plan.coverUsd > plan.maxPrice) return null;
    return { amountIn: BigInt(q.amountIn), tokens: plan.coverUsd };
  }
  // The budget cannot buy the full cover: spend exactly the max premium (allowed on chain).
  const y = yesForUsdc(pool, Number(maxRaw));
  const tokens = y ? usd(y.tokens) : 0;
  if (!(tokens > 0) || plan.maxPremiumUsd / tokens > plan.maxPrice) return null;
  return { amountIn: maxRaw, tokens };
}

/** The `renew_cover` instruction against a posted Pyth `PriceUpdateV2`. */
export async function renewCoverInstruction(
  client: BackstopClient,
  plan: PlanView,
  pmMarket: PublicKey,
  amountIn: bigint,
  priceUpdate: PublicKey,
): Promise<TransactionInstruction> {
  const pm = await client.pm();
  const { collateralMint } = await client.fetchConfig();
  const planKey = new PublicKey(plan.address);
  const owner = new PublicKey(plan.owner);
  const yesMint = pm.yesMint(pmMarket);
  const noMint = pm.noMint(pmMarket);
  const ma = marketAuthorityPda(client.programId);
  return methods(client)
    .renewCover(new BN(amountIn.toString()))
    .accountsPartial({
      caller: client.wallet.publicKey,
      plan: planKey,
      ownerUsdc: getAssociatedTokenAddressSync(collateralMint, owner, true),
      planAuthority: planAuthorityPda(client.programId),
      planUsdc: getAssociatedTokenAddressSync(collateralMint, planKey, true),
      planYes: getAssociatedTokenAddressSync(yesMint, planKey, true),
      planNo: getAssociatedTokenAddressSync(noMint, planKey, true),
      config: configPda(client.programId),
      touchMarket: touchMarketPda(pmMarket, client.programId),
      pmMarket,
      collateralMint,
      yesMint,
      noMint,
      pmVault: pm.marketVault(pmMarket),
      daoUsdc: getAssociatedTokenAddressSync(collateralMint, PROTOCOL_DAO, true),
      marketAuthority: ma,
      creatorUsdc: getAssociatedTokenAddressSync(collateralMint, ma, true),
      priceUpdate,
      pmAmmProgram: PM_AMM_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
    })
    .instruction();
}

/** Renews against an already posted `PriceUpdateV2` (for example Pyth's sponsored push-feed account). */
export async function renewCover(client: BackstopClient, plan: PlanView, pmMarket: PublicKey, amountIn: bigint, priceUpdate: PublicKey): Promise<string> {
  const ix = await renewCoverInstruction(client, plan, pmMarket, amountIn, priceUpdate);
  return client.sendTx([ComputeBudgetProgram.setComputeUnitLimit({ units: CU_RENEW }), ix]);
}

/** Pyth's sponsored push-feed account (shard 0) for an asset: a Full `PriceUpdateV2` the receiver keeps fresh. */
export const pushFeedAccount = (asset: Asset, shard = 0) => {
  const seed = Buffer.alloc(2);
  seed.writeUInt16LE(shard);
  return PublicKey.findProgramAddressSync([seed, feedIdFor(asset)], new PublicKey("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT"))[0];
};

/**
 * Posts a Hermes update (base64, fresh) and renews against it in one batch signed by the client's
 * wallet. Pass the Pyth receiver class (Node callers load it with `require`, see the keeper).
 */
export async function postAndRenewCover(
  PythSolanaReceiver: new (cfg: any) => any,
  client: BackstopClient,
  plan: PlanView,
  pmMarket: PublicKey,
  amountIn: bigint,
  hermesUpdateBase64: string,
): Promise<string[]> {
  const feedId = `0x${feedIdFor(plan.asset).toString("hex")}`;
  const receiver = new PythSolanaReceiver({ connection: client.connection, wallet: client.wallet as never });
  const builder = receiver.newTransactionBuilder({ closeUpdateAccounts: true });
  await builder.addPostPriceUpdates([hermesUpdateBase64]);
  await builder.addPriceConsumerInstructions(async (getPriceUpdateAccount: (id: string) => PublicKey) => [
    { instruction: await renewCoverInstruction(client, plan, pmMarket, amountIn, getPriceUpdateAccount(feedId)), signers: [], computeUnits: CU_RENEW },
  ]);
  const txs = await builder.buildVersionedTransactions({ computeUnitPriceMicroLamports: 50_000 });
  return receiver.provider.sendAll(txs, { skipPreflight: false });
}

/** YES a plan holds in each of `markets` (raw > 0 only). */
export async function fetchPlanHoldings(client: BackstopClient, plan: PublicKey, markets: TouchMarketView[]) {
  if (markets.length === 0) return [];
  const pm = await client.pm();
  const atas = markets.map((m) => getAssociatedTokenAddressSync(pm.yesMint(new PublicKey(m.pmMarket)), plan, true));
  const infos = await client.connection.getMultipleAccountsInfo(atas.slice(0, 100), "confirmed");
  const out: { market: TouchMarketView; tokens: number; raw: bigint }[] = [];
  infos.forEach((info, i) => {
    if (!info) return;
    const amount = AccountLayout.decode(info.data).amount;
    if (amount > 0n) out.push({ market: markets[i]!, tokens: usd(amount), raw: amount });
  });
  return out;
}

/** Anyone: pays `rawAmount` of a plan's touched YES to the plan owner. */
export async function payoutPlan(client: BackstopClient, plan: PlanView, pmMarket: PublicKey, rawAmount: bigint): Promise<string> {
  const pm = await client.pm();
  const { collateralMint } = await client.fetchConfig();
  const planKey = new PublicKey(plan.address);
  const owner = new PublicKey(plan.owner);
  const yesMint = pm.yesMint(pmMarket);
  const pa = payoutAuthorityPda(client.programId);
  const ix = await methods(client)
    .payoutPlan(new BN(rawAmount.toString()))
    .accountsPartial({
      caller: client.wallet.publicKey,
      plan: planKey,
      owner,
      planYes: getAssociatedTokenAddressSync(yesMint, planKey, true),
      ownerUsdc: getAssociatedTokenAddressSync(collateralMint, owner, true),
      config: configPda(client.programId),
      vault: vaultPda(client.programId),
      risk: riskPda(client.programId),
      vaultAuthority: vaultAuthorityPda(client.programId),
      vaultUsdc: vaultUsdcAta(collateralMint, client.programId),
      touchMarket: touchMarketPda(pmMarket, client.programId),
      pmMarket,
      yesMint,
      collateralMint,
      payoutAuthority: pa,
      payoutYes: getAssociatedTokenAddressSync(yesMint, pa, true),
      payoutLedger: payoutLedgerPda(pmMarket, client.programId),
      systemProgram: SystemProgram.programId,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
    })
    .instruction();
  return client.sendTx([ComputeBudgetProgram.setComputeUnitLimit({ units: CU_PAYOUT }), ix]);
}

export interface PlanActivity {
  kind: "renewed" | "paid" | "opened" | "updated" | "closed";
  signature: string;
  time: number;
  pmMarket?: string;
  premiumUsd?: number;
  coverUsd?: number;
  paidUsd?: number;
  endTs?: number;
}

/** The plan's history from its program events (renewals, payouts, changes), newest first. */
export async function fetchPlanActivity(client: BackstopClient, plan: PublicKey, limit = 40): Promise<PlanActivity[]> {
  const sigs = await client.connection.getSignaturesForAddress(plan, { limit }, "confirmed");
  const parser = new EventParser(client.programId, client.program.coder);
  const out: PlanActivity[] = [];
  for (const s of sigs) {
    if (s.err) continue;
    const tx = await client.connection.getTransaction(s.signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    const logs = tx?.meta?.logMessages;
    if (!logs) continue;
    const time = tx?.blockTime ?? s.blockTime ?? 0;
    for (const ev of parser.parseLogs(logs)) {
      const d = camelize<Record<string, any>>(ev.data as Record<string, any>);
      const name = ev.name.charAt(0).toUpperCase() + ev.name.slice(1);
      if (d.plan && new PublicKey(d.plan).toBase58() !== plan.toBase58()) continue;
      if (name === "CoverRenewed")
        out.push({
          kind: "renewed",
          signature: s.signature,
          time,
          pmMarket: new PublicKey(d.pmMarket).toBase58(),
          premiumUsd: usd(BigInt(d.premium.toString())),
          coverUsd: usd(BigInt(d.yesBought.toString())),
          endTs: Number(d.endTs.toString()),
        });
      else if (name === "PlanPaidOut")
        out.push({ kind: "paid", signature: s.signature, time, pmMarket: new PublicKey(d.pmMarket).toBase58(), paidUsd: usd(BigInt(d.usdcPaid.toString())) });
      else if (name === "PlanOpened") out.push({ kind: "opened", signature: s.signature, time });
      else if (name === "PlanUpdated") out.push({ kind: "updated", signature: s.signature, time });
      else if (name === "PlanClosed") out.push({ kind: "closed", signature: s.signature, time });
    }
  }
  return out.sort((a, b) => b.time - a.time);
}
