// Helpers for the backstop program tests: instruction builders from the generated
// IDL, PDAs, Pyth PriceUpdateV2 fixtures, SPL token and pm-AMM trading helpers.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { TestSvm as LiteSVM } from "./svm";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  AccountLayout,
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  FIXTURES,
  PM_AMM_ID,
  PYTH_RECEIVER_ID,
  TOKEN_METADATA_ID,
  createMockUsdc,
  createSvm,
  fundedKeypair,
  pmMarketAccounts,
  send,
} from "./index";

const ROOT = join(FIXTURES, "..", "..");
export const BACKSTOP_SO = process.env.BACKSTOP_SO ?? join(ROOT, "target", "deploy", "backstop.so");
export const BACKSTOP_IDL_PATH = join(ROOT, "packages", "sdk", "src", "idl", "backstop.json");
export const BACKSTOP_IDL = JSON.parse(readFileSync(BACKSTOP_IDL_PATH, "utf8"));
export const BACKSTOP_ID = new PublicKey(BACKSTOP_IDL.address);
export const PROTOCOL_DAO = new PublicKey("4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph");

export const SOL_FEED = Buffer.from("ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d", "hex");
export const BTC_FEED = Buffer.from("e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43", "hex");

export const DOWN = 0;
export const UP = 1;

// ---- encoding --------------------------------------------------------------
export const u8 = (n: number) => Buffer.from([n]);
export const u16le = (n: number) => {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n);
  return b;
};
export const i32le = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeInt32LE(n);
  return b;
};
export const u64le = (n: bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(n);
  return b;
};
export const i64le = (n: bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigInt64LE(n);
  return b;
};
const str = (s: string) => Buffer.concat([u32(Buffer.byteLength(s)), Buffer.from(s, "utf8")]);
const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};

function idlDisc(kind: "instructions" | "accounts" | "events", name: string): Buffer {
  const item = BACKSTOP_IDL[kind].find((i: { name: string }) => i.name === name);
  if (!item) throw new Error(`${name} not in backstop IDL ${kind}`);
  return Buffer.from(item.discriminator);
}

const PM_IDL = JSON.parse(readFileSync(join(FIXTURES, "idl", "pm_amm.json"), "utf8"));
function pmDisc(name: string): Buffer {
  const ix = PM_IDL.instructions.find((i: { name: string }) => i.name === name);
  if (!ix) throw new Error(`pm-AMM instruction ${name} not in IDL`);
  return Buffer.from(ix.discriminator);
}

// ---- PDAs ------------------------------------------------------------------
export const configPda = () => PublicKey.findProgramAddressSync([Buffer.from("config")], BACKSTOP_ID)[0];
export const marketAuthorityPda = () => PublicKey.findProgramAddressSync([Buffer.from("authority")], BACKSTOP_ID)[0];
export const touchMarketPda = (pmMarket: PublicKey) =>
  PublicKey.findProgramAddressSync([Buffer.from("touch"), pmMarket.toBuffer()], BACKSTOP_ID)[0];
export const ata = (mint: PublicKey, owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true);

// ---- backstop instructions -------------------------------------------------
const w = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: true });
const r = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: false });
const sw = (pubkey: PublicKey) => ({ pubkey, isSigner: true, isWritable: true });
const sr = (pubkey: PublicKey) => ({ pubkey, isSigner: true, isWritable: false });

export function initializeIx(p: {
  admin: PublicKey;
  collateralMint: PublicKey;
  keeper: PublicKey;
  feeDestination: PublicKey;
  graceSecs: bigint;
}) {
  const authority = marketAuthorityPda();
  return new TransactionInstruction({
    programId: BACKSTOP_ID,
    keys: [
      sw(p.admin),
      w(configPda()),
      r(authority),
      r(p.collateralMint),
      w(ata(p.collateralMint, authority)),
      r(p.feeDestination),
      r(SystemProgram.programId),
      r(TOKEN_PROGRAM_ID),
      r(ASSOCIATED_TOKEN_PROGRAM_ID),
      r(programDataPda()),
    ],
    data: Buffer.concat([idlDisc("instructions", "initialize"), p.keeper.toBuffer(), p.feeDestination.toBuffer(), i64le(p.graceSecs)]),
  });
}

export function setConfigIx(p: { admin: PublicKey; keeper: PublicKey; feeDestination: PublicKey; graceSecs: bigint }) {
  return new TransactionInstruction({
    programId: BACKSTOP_ID,
    keys: [sr(p.admin), w(configPda()), r(p.feeDestination)],
    data: Buffer.concat([idlDisc("instructions", "set_config"), p.keeper.toBuffer(), p.feeDestination.toBuffer(), i64le(p.graceSecs)]),
  });
}

export function createTouchMarketIx(p: {
  keeper: PublicKey;
  collateralMint: PublicKey;
  marketId: bigint;
  feedId: Buffer;
  direction: number;
  barrierE8: bigint;
  endTs: bigint;
  initialPriceBps: number;
  name: string;
  /** Pyth `PriceUpdateV2` checked at creation (UP01); see `safePriceUpdate`. */
  priceUpdate: PublicKey;
}) {
  const a = pmMarketAccounts(p.marketId);
  return new TransactionInstruction({
    programId: BACKSTOP_ID,
    keys: [
      sw(p.keeper),
      w(configPda()),
      w(marketAuthorityPda()),
      w(touchMarketPda(a.market)),
      w(a.market),
      r(p.collateralMint),
      w(a.yesMint),
      w(a.noMint),
      w(a.vault),
      w(a.yesMetadata),
      w(a.noMetadata),
      r(TOKEN_METADATA_ID),
      r(PM_AMM_ID),
      r(SystemProgram.programId),
      r(TOKEN_PROGRAM_ID),
      r(SYSVAR_RENT_PUBKEY),
      r(p.priceUpdate),
    ],
    data: Buffer.concat([
      idlDisc("instructions", "create_touch_market"),
      u64le(p.marketId),
      p.feedId,
      u8(p.direction),
      i64le(p.barrierE8),
      i64le(p.endTs),
      u16le(p.initialPriceBps),
      str(p.name),
    ]),
  });
}

export function recordTouchIx(p: { touchMarket: PublicKey; priceUpdate: PublicKey }) {
  return new TransactionInstruction({
    programId: BACKSTOP_ID,
    keys: [w(p.touchMarket), r(p.priceUpdate)],
    data: idlDisc("instructions", "record_touch"),
  });
}

export function resolveIx(p: { pmMarket: PublicKey; touchMarket?: PublicKey }) {
  return new TransactionInstruction({
    programId: BACKSTOP_ID,
    keys: [r(configPda()), w(p.touchMarket ?? touchMarketPda(p.pmMarket)), r(marketAuthorityPda()), w(p.pmMarket), r(PM_AMM_ID)],
    data: idlDisc("instructions", "resolve"),
  });
}

export function sweepFeesIx(p: { collateralMint: PublicKey; feeDestination: PublicKey }) {
  const authority = marketAuthorityPda();
  return new TransactionInstruction({
    programId: BACKSTOP_ID,
    keys: [r(configPda()), r(authority), w(ata(p.collateralMint, authority)), w(p.feeDestination), r(TOKEN_PROGRAM_ID), r(vaultPdaAddr())],
    data: idlDisc("instructions", "sweep_fees"),
  });
}

// ---- account decoding --------------------------------------------------------
export interface ConfigData {
  admin: PublicKey;
  keeper: PublicKey;
  collateralMint: PublicKey;
  feeDestination: PublicKey;
  graceSecs: bigint;
  nextMarketNonce: bigint;
}

function readAccount(svm: LiteSVM, addr: PublicKey, name: string): Buffer {
  const acc = svm.getAccount(addr);
  if (!acc) throw new Error(`${name} ${addr.toBase58()} not found`);
  const data = Buffer.from(acc.data);
  if (!data.subarray(0, 8).equals(idlDisc("accounts", name))) throw new Error(`${addr.toBase58()} is not a ${name}`);
  return data;
}

export function fetchConfig(svm: LiteSVM): ConfigData {
  const d = readAccount(svm, configPda(), "Config");
  return {
    admin: new PublicKey(d.subarray(8, 40)),
    keeper: new PublicKey(d.subarray(40, 72)),
    collateralMint: new PublicKey(d.subarray(72, 104)),
    feeDestination: new PublicKey(d.subarray(104, 136)),
    graceSecs: d.readBigInt64LE(136),
    nextMarketNonce: d.readBigUInt64LE(144),
  };
}

export interface TouchMarketData {
  pmMarket: PublicKey;
  feedId: Buffer;
  direction: number;
  barrierE8: bigint;
  startTs: bigint;
  endTs: bigint;
  touched: boolean;
  touchedPriceE8: bigint;
  touchedPublishTime: bigint;
  resolved: boolean;
}

export function fetchTouchMarket(svm: LiteSVM, addr: PublicKey): TouchMarketData {
  const d = readAccount(svm, addr, "TouchMarket");
  return {
    pmMarket: new PublicKey(d.subarray(8, 40)),
    feedId: Buffer.from(d.subarray(40, 72)),
    direction: d.readUInt8(72),
    barrierE8: d.readBigInt64LE(73),
    startTs: d.readBigInt64LE(81),
    endTs: d.readBigInt64LE(89),
    touched: d.readUInt8(97) === 1,
    touchedPriceE8: d.readBigInt64LE(98),
    touchedPublishTime: d.readBigInt64LE(106),
    resolved: d.readUInt8(114) === 1,
  };
}

/** pm-AMM `Market` fields we assert on (layout from pm-AMM `state.rs`). */
export function fetchPmMarket(svm: LiteSVM, addr: PublicKey) {
  const acc = svm.getAccount(addr);
  if (!acc) throw new Error(`pm market ${addr.toBase58()} not found`);
  const d = Buffer.from(acc.data);
  // 8 disc, authority 32, market_id 8, 4 pubkeys 128, start 8, end 8, 3*u128, last_accrual 8,
  // 2*u128, 2*u64, u128 total_lp_shares, then resolved, winning_side.
  const resolvedAt = 8 + 32 + 8 + 128 + 8 + 8 + 48 + 8 + 32 + 16 + 16;
  return {
    authority: new PublicKey(d.subarray(8, 40)),
    marketId: d.readBigUInt64LE(40),
    endTs: d.readBigInt64LE(8 + 32 + 8 + 128 + 8),
    resolved: d.readUInt8(resolvedAt) === 1,
    /** 0 unresolved, 1 YES, 2 NO */
    winningSide: d.readUInt8(resolvedAt + 1),
  };
}

export function tokenBalance(svm: LiteSVM, account: PublicKey): bigint {
  const acc = svm.getAccount(account);
  if (!acc) return 0n;
  return AccountLayout.decode(Buffer.from(acc.data)).amount;
}

// ---- Pyth PriceUpdateV2 fixtures ---------------------------------------------
/** sha256("account:PriceUpdateV2")[..8] */
export const PRICE_UPDATE_V2_DISC = Buffer.from([34, 241, 35, 99, 157, 126, 244, 205]);

export interface PriceUpdateParams {
  feedId: Buffer;
  price: bigint;
  exponent?: number;
  publishTime: bigint;
  /** Confidence in the same exponent as `price`; default 1_000_000 (0.01 at e-8). */
  conf?: bigint;
  verification?: "full" | { partial: number };
  owner?: PublicKey;
  discriminator?: Buffer;
}

/** Bytes of a PriceUpdateV2 account, mirroring pyth_solana_receiver_sdk::price_update. */
export function priceUpdateData(p: PriceUpdateParams): Buffer {
  const level = p.verification === undefined || p.verification === "full" ? Buffer.from([1]) : Buffer.from([0, p.verification.partial]);
  const body = Buffer.concat([
    p.discriminator ?? PRICE_UPDATE_V2_DISC,
    Keypair.generate().publicKey.toBuffer(), // write_authority
    level,
    p.feedId,
    i64le(p.price),
    u64le(p.conf ?? 1_000_000n), // conf
    i32le(p.exponent ?? -8),
    i64le(p.publishTime),
    i64le(p.publishTime - 1n), // prev_publish_time
    i64le(p.price), // ema_price
    u64le(1_000_000n), // ema_conf
    u64le(1n), // posted_slot
  ]);
  const out = Buffer.alloc(134); // PriceUpdateV2::LEN
  body.copy(out);
  return out;
}

/** Writes a PriceUpdateV2 account owned by the Pyth receiver (or `owner`) and returns its address. */
export function writePriceUpdate(svm: LiteSVM, p: PriceUpdateParams): PublicKey {
  const addr = Keypair.generate().publicKey;
  const data = priceUpdateData(p);
  svm.setAccount(addr, {
    lamports: svm.minimumBalanceForRentExemption(BigInt(data.length)),
    data,
    owner: p.owner ?? PYTH_RECEIVER_ID,
    executable: false,
  });
  return addr;
}

/**
 * A fresh, fully verified price 10% on the safe side of `barrierE8` (above a Down barrier,
 * below an Up one), published at the current clock: what `create_touch_market` needs.
 */
export function safePriceUpdate(svm: LiteSVM, feedId: Buffer, direction: number, barrierE8: bigint): PublicKey {
  const price = direction === DOWN ? barrierE8 + barrierE8 / 10n + 1n : barrierE8 - barrierE8 / 10n - 1n;
  return writePriceUpdate(svm, { feedId, price: price > 0n ? price : 1n, publishTime: svm.getClock().unixTimestamp });
}

// ---- SPL helpers -------------------------------------------------------------
export function createAta(svm: LiteSVM, payer: Keypair, mint: PublicKey, owner: PublicKey): PublicKey {
  const addr = ata(mint, owner);
  send(svm, [createAssociatedTokenAccountIdempotentInstruction(payer.publicKey, addr, owner, mint)], payer);
  return addr;
}

export function mintTo(svm: LiteSVM, mintAuthority: Keypair, mint: PublicKey, dest: PublicKey, amount: bigint) {
  send(svm, [createMintToInstruction(mint, dest, mintAuthority.publicKey, amount)], mintAuthority);
}

// ---- pm-AMM trading helpers ----------------------------------------------------
export function depositLiquidityIx(p: { signer: PublicKey; marketId: bigint; collateralMint: PublicKey; userCollateral: PublicKey; amount: bigint }) {
  const a = pmMarketAccounts(p.marketId);
  const lp = PublicKey.findProgramAddressSync([Buffer.from("lp"), a.market.toBuffer(), p.signer.toBuffer()], PM_AMM_ID)[0];
  return new TransactionInstruction({
    programId: PM_AMM_ID,
    keys: [sw(p.signer), w(a.market), r(p.collateralMint), w(a.vault), w(p.userCollateral), w(lp), r(SystemProgram.programId), r(TOKEN_PROGRAM_ID)],
    data: Buffer.concat([pmDisc("deposit_liquidity"), u64le(p.amount)]),
  });
}

export const SWAP_USDC_TO_YES = 0;

export function swapIx(p: {
  signer: PublicKey;
  marketId: bigint;
  collateralMint: PublicKey;
  userCollateral: PublicKey;
  userYes: PublicKey;
  userNo: PublicKey;
  daoUsdc: PublicKey;
  creatorUsdc: PublicKey;
  direction: number;
  amountIn: bigint;
  minOutput: bigint;
}) {
  const a = pmMarketAccounts(p.marketId);
  return new TransactionInstruction({
    programId: PM_AMM_ID,
    keys: [
      sw(p.signer),
      w(a.market),
      r(p.collateralMint),
      w(a.yesMint),
      w(a.noMint),
      w(a.vault),
      w(p.userCollateral),
      w(p.userYes),
      w(p.userNo),
      w(p.daoUsdc),
      w(p.creatorUsdc),
      r(TOKEN_PROGRAM_ID),
    ],
    data: Buffer.concat([pmDisc("swap"), u8(p.direction), u64le(p.amountIn), u64le(p.minOutput)]),
  });
}

export function claimWinningsIx(p: {
  signer: PublicKey;
  marketId: bigint;
  collateralMint: PublicKey;
  userYes: PublicKey;
  userNo: PublicKey;
  userCollateral: PublicKey;
  amount: bigint;
}) {
  const a = pmMarketAccounts(p.marketId);
  return new TransactionInstruction({
    programId: PM_AMM_ID,
    keys: [
      sr(p.signer),
      w(a.market),
      r(p.collateralMint),
      w(a.yesMint),
      w(a.noMint),
      w(a.vault),
      w(p.userYes),
      w(p.userNo),
      w(p.userCollateral),
      r(TOKEN_PROGRAM_ID),
    ],
    data: Buffer.concat([pmDisc("claim_winnings"), u64le(p.amount)]),
  });
}

// ---- transaction helpers -------------------------------------------------------
/** Sends a transaction that must fail; returns the joined program logs. */
export function sendFail(svm: LiteSVM, ixs: TransactionInstruction[], payer: Keypair, extraSigners: Keypair[] = []): string {
  const tx = new Transaction();
  tx.recentBlockhash = svm.latestBlockhash();
  tx.feePayer = payer.publicKey;
  tx.add(...ixs);
  tx.sign(payer, ...extraSigners);
  const res = svm.sendTransaction(tx);
  if (!("err" in res)) {
    svm.expireBlockhash();
    throw new Error("transaction was expected to fail but succeeded");
  }
  // Read the logs before touching the SVM again: the native result does not outlive it.
  const logs = res.meta().logs().join("\n");
  svm.expireBlockhash();
  return logs;
}

// ---- upgradeable deploy --------------------------------------------------------
export const BPF_UPGRADEABLE_LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
export const programDataPda = () => PublicKey.findProgramAddressSync([BACKSTOP_ID.toBuffer()], BPF_UPGRADEABLE_LOADER)[0];
const vaultPdaAddr = () => PublicKey.findProgramAddressSync([Buffer.from("vault")], BACKSTOP_ID)[0];

/**
 * Loads backstop as a BPF upgradeable program whose upgrade authority is `authority`
 * (`null` = immutable), like a real `solana program deploy`. `initialize` checks it.
 */
export function addBackstopUpgradeable(svm: LiteSVM, authority: PublicKey | null) {
  const elf = readFileSync(BACKSTOP_SO);
  const programData = programDataPda();
  // UpgradeableLoaderState::ProgramData { slot: u64, upgrade_authority_address: Option<Pubkey> } + ELF
  const header = Buffer.alloc(4 + 8 + 1 + 32);
  header.writeUInt32LE(3, 0);
  if (authority) {
    header[12] = 1;
    authority.toBuffer().copy(header, 13);
  }
  const pdData = Buffer.concat([header, elf]);
  svm.setAccount(programData, { lamports: svm.minimumBalanceForRentExemption(BigInt(pdData.length)), data: pdData, owner: BPF_UPGRADEABLE_LOADER });
  const progData = Buffer.alloc(4 + 32);
  progData.writeUInt32LE(2, 0);
  programData.toBuffer().copy(progData, 4);
  svm.setAccount(BACKSTOP_ID, { lamports: svm.minimumBalanceForRentExemption(36n), data: progData, owner: BPF_UPGRADEABLE_LOADER, executable: true });
}

export function setTime(svm: LiteSVM, ts: bigint) {
  const clock = svm.getClock();
  clock.unixTimestamp = ts;
  svm.setClock(clock);
}

// ---- a ready-to-use environment ------------------------------------------------
export interface Env {
  svm: LiteSVM;
  admin: Keypair;
  keeper: Keypair;
  usdc: PublicKey;
  feeDestination: PublicKey;
}

export const GRACE_SECS = 600n;

/** LiteSVM with the externals plus backstop, a mock USDC and an initialized Config. */
export function setupEnv(): Env {
  if (!existsSync(BACKSTOP_SO)) throw new Error(`${BACKSTOP_SO} missing: run \`anchor build --ignore-keys\` first`);
  const svm = createSvm();
  const admin = fundedKeypair(svm);
  addBackstopUpgradeable(svm, admin.publicKey);
  const keeper = fundedKeypair(svm);
  const usdc = createMockUsdc(svm, admin);
  const feeDestination = createAta(svm, admin, usdc, admin.publicKey);
  send(svm, [initializeIx({ admin: admin.publicKey, collateralMint: usdc, keeper: keeper.publicKey, feeDestination, graceSecs: GRACE_SECS })], admin);
  return { svm, admin, keeper, usdc, feeDestination };
}
