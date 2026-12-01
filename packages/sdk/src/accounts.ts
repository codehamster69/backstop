import { BorshAccountsCoder } from "@anchor-lang/core";
import { PublicKey } from "@solana/web3.js";
import type { Direction } from "@backstop/core";
import { BACKSTOP_IDL } from "./constants";

/** On-chain `Config` (raw units). */
export interface ConfigAccount {
  admin: PublicKey;
  keeper: PublicKey;
  collateralMint: PublicKey;
  feeDestination: PublicKey;
  graceSecs: number;
  nextMarketNonce: bigint;
}

/** On-chain `Vault`. */
export interface VaultAccount {
  state: "open" | "live";
  epoch: number;
  activeAllocations: number;
  shareMint: PublicKey;
  usdcAccount: PublicKey;
}

/** On-chain `Allocation` (amount is raw USDC). */
export interface AllocationAccount {
  pmMarket: PublicKey;
  amount: bigint;
  settled: boolean;
}

/** On-chain `TouchMarket` (raw units: prices are e8). */
export interface TouchMarketAccount {
  pmMarket: PublicKey;
  feedId: Uint8Array;
  direction: Direction;
  barrierE8: bigint;
  startTs: number;
  endTs: number;
  touched: boolean;
  touchedPriceE8: bigint;
  touchedPublishTime: number;
  resolved: boolean;
}

/** On-chain `RiskState` (raw USDC units; bps are basis points). */
export interface RiskAccount {
  reserveBps: number;
  maxAllocationBps: number;
  payoutFeeBps: number;
  depositCap: bigint;
  payoutsOutstanding: bigint;
  totalPayouts: bigint;
  totalCollected: bigint;
}

/** On-chain `PayoutLedger` (raw USDC units). */
export interface PayoutLedgerAccount {
  pmMarket: PublicKey;
  yesBought: bigint;
  usdcPaid: bigint;
  fees: bigint;
  collected: boolean;
}

type Bn = { toString(): string; toNumber(): number };
const big = (v: Bn) => BigInt(v.toString());

/** BorshAccountsCoder returns snake_case field names (only `program.account.*` camel-cases them). */
export function camelize<T extends Record<string, any>>(o: Record<string, any>): T {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(o)) out[k.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase())] = v;
  return out as T;
}

let coder: BorshAccountsCoder | undefined;
const accountsCoder = () => (coder ??= new BorshAccountsCoder(BACKSTOP_IDL as never));

/** Decodes a `Config` account; throws if the discriminator does not match. */
export function decodeConfig(data: Buffer | Uint8Array): ConfigAccount {
  const a = camelize(accountsCoder().decode("Config", Buffer.from(data)));
  return {
    admin: a.admin,
    keeper: a.keeper,
    collateralMint: a.collateralMint,
    feeDestination: a.feeDestination,
    graceSecs: a.graceSecs.toNumber(),
    nextMarketNonce: big(a.nextMarketNonce),
  };
}

/** Decodes a `TouchMarket` account; throws if the discriminator does not match. */
export function decodeTouchMarket(data: Buffer | Uint8Array): TouchMarketAccount {
  const a = camelize(accountsCoder().decode("TouchMarket", Buffer.from(data)));
  return {
    pmMarket: a.pmMarket,
    feedId: Uint8Array.from(a.feedId),
    direction: a.direction === 0 ? "down" : "up",
    barrierE8: big(a.barrierE8),
    startTs: a.startTs.toNumber(),
    endTs: a.endTs.toNumber(),
    touched: a.touched,
    touchedPriceE8: big(a.touchedPriceE8),
    touchedPublishTime: a.touchedPublishTime.toNumber(),
    resolved: a.resolved,
  };
}

export function decodeVault(data: Buffer | Uint8Array): VaultAccount {
  const a = camelize(accountsCoder().decode("Vault", Buffer.from(data)));
  return {
    state: a.state === 0 ? "open" : "live",
    epoch: a.epoch.toNumber(),
    activeAllocations: a.activeAllocations,
    shareMint: a.shareMint,
    usdcAccount: a.usdcAccount,
  };
}

export function decodeAllocation(data: Buffer | Uint8Array): AllocationAccount {
  const a = camelize(accountsCoder().decode("Allocation", Buffer.from(data)));
  return { pmMarket: a.pmMarket, amount: big(a.amount), settled: a.settled };
}

export function decodeRisk(data: Buffer | Uint8Array): RiskAccount {
  const a = camelize(accountsCoder().decode("RiskState", Buffer.from(data)));
  return {
    reserveBps: a.reserveBps,
    maxAllocationBps: a.maxAllocationBps,
    payoutFeeBps: a.payoutFeeBps,
    depositCap: big(a.depositCap),
    payoutsOutstanding: big(a.payoutsOutstanding),
    totalPayouts: big(a.totalPayouts),
    totalCollected: big(a.totalCollected),
  };
}

export function decodePayoutLedger(data: Buffer | Uint8Array): PayoutLedgerAccount {
  const a = camelize(accountsCoder().decode("PayoutLedger", Buffer.from(data)));
  return { pmMarket: a.pmMarket, yesBought: big(a.yesBought), usdcPaid: big(a.usdcPaid), fees: big(a.fees), collected: a.collected };
}

/** Discriminator bytes of an account type, for getProgramAccounts memcmp filters. */
export function accountDiscriminator(name: "Config" | "TouchMarket" | "Vault" | "Allocation" | "RiskState" | "PayoutLedger" | "CoverPlan"): Buffer {
  const item = BACKSTOP_IDL.accounts.find((x) => x.name === name);
  if (!item) throw new Error(`${name} missing from the backstop IDL`);
  return Buffer.from(item.discriminator);
}
