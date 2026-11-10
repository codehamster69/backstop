import { base58Encode } from "./base58";
import { PositionsError } from "./errors";
import type { Asset, PerpPosition } from "./types";

/**
 * Jupiter Perps account layouts. Offsets follow Jupiter's published IDL
 * (jupiter-perps-anchor-idl-parsing) and were checked against live mainnet
 * accounts and perps-api.jup.ag (see README). Borsh, no padding, 8 byte
 * Anchor discriminator first. Accounts may be longer than the fields we read.
 */
export const JUPITER_PERPS_PROGRAM = "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu";

/** sha256("account:Position")[..8] */
export const POSITION_DISCRIMINATOR = Uint8Array.from([0xaa, 0xbc, 0x8f, 0xe4, 0x7a, 0x40, 0xf7, 0xd0]);

const MINT_TO_ASSET: Record<string, Asset> = {
  So11111111111111111111111111111111111111112: "SOL",
  "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh": "BTC",
  "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs": "ETH",
};

const POS = {
  owner: 8,
  custody: 72,
  collateralCustody: 104,
  side: 152,
  price: 153,
  sizeUsd: 161,
  collateralUsd: 169,
  cumulativeInterestSnapshot: 185,
  minLength: 210,
};

const CUSTODY = {
  mint: 40,
  maxLeverage: 175, // pricing.maxLeverage, u64, BPS (5_000_000 = 500x)
  cumulativeInterestRate: 262, // fundingRateState, u128
  decreasePositionBps: 304,
  minLength: 312,
};

const USD_DECIMALS = 1e6;
const BPS = 10_000;
const RATE_POWER = 10n ** 9n;

export interface DecodedPosition {
  custody: string;
  collateralCustody: string;
  side: "long" | "short";
  price: bigint;
  sizeUsd: bigint;
  collateralUsd: bigint;
  cumulativeInterestSnapshot: bigint;
}

export interface DecodedCustody {
  mint: string;
  asset: Asset | null;
  maxLeverageBps: bigint;
  cumulativeInterestRate: bigint;
  decreasePositionBps: bigint;
}

function view(data: Uint8Array): DataView {
  return new DataView(data.buffer, data.byteOffset, data.byteLength);
}

function u64(data: Uint8Array, offset: number): bigint {
  return view(data).getBigUint64(offset, true);
}

function u128(data: Uint8Array, offset: number): bigint {
  return u64(data, offset) + (u64(data, offset + 8) << 64n);
}

export function hasPositionDiscriminator(data: Uint8Array): boolean {
  return POSITION_DISCRIMINATOR.every((b, i) => data[i] === b);
}

export function decodePosition(data: Uint8Array): DecodedPosition {
  if (data.length < POS.minLength || !hasPositionDiscriminator(data)) {
    throw new PositionsError("DECODE_FAILED", "not a Jupiter Perps Position account");
  }
  const sideByte = data[POS.side];
  if (sideByte !== 1 && sideByte !== 2) {
    throw new PositionsError("DECODE_FAILED", `unexpected position side byte ${sideByte}`);
  }
  return {
    custody: base58Encode(data.subarray(POS.custody, POS.custody + 32)),
    collateralCustody: base58Encode(data.subarray(POS.collateralCustody, POS.collateralCustody + 32)),
    side: sideByte === 1 ? "long" : "short",
    price: u64(data, POS.price),
    sizeUsd: u64(data, POS.sizeUsd),
    collateralUsd: u64(data, POS.collateralUsd),
    cumulativeInterestSnapshot: u128(data, POS.cumulativeInterestSnapshot),
  };
}

export function decodeCustody(data: Uint8Array): DecodedCustody {
  if (data.length < CUSTODY.minLength) {
    throw new PositionsError("DECODE_FAILED", "Custody account too short");
  }
  const mint = base58Encode(data.subarray(CUSTODY.mint, CUSTODY.mint + 32));
  return {
    mint,
    asset: MINT_TO_ASSET[mint] ?? null,
    maxLeverageBps: u64(data, CUSTODY.maxLeverage),
    cumulativeInterestRate: u128(data, CUSTODY.cumulativeInterestRate),
    decreasePositionBps: u64(data, CUSTODY.decreasePositionBps),
  };
}

/**
 * Jupiter's liquidation rule: a position is liquidated when
 *   collateral + pnl - borrowFee - closeFee < size / maxLeverage.
 * Solving for price (pnl = size * (price/entry - 1) for longs, the mirror for shorts):
 *   k = (collateral - borrowFee - closeFee - size / maxLeverage) / size
 *   long : liq = entry * (1 - k)      short: liq = entry * (1 + k)
 * The borrow fee uses the last on-chain cumulative rate (accrual since the
 * custody's last update is not included, which is a few hours at most).
 */
export function buildPosition(
  pos: DecodedPosition,
  market: DecodedCustody,
  collateral: DecodedCustody,
): PerpPosition | null {
  if (!market.asset || pos.sizeUsd === 0n) return null;
  const sizeUsd = Number(pos.sizeUsd) / USD_DECIMALS;
  const collateralUsd = Number(pos.collateralUsd) / USD_DECIMALS;
  const entryPrice = Number(pos.price) / USD_DECIMALS;
  const borrowFeeUsd =
    Number(((collateral.cumulativeInterestRate - pos.cumulativeInterestSnapshot) * pos.sizeUsd) / RATE_POWER) /
    USD_DECIMALS;
  const closeFeeUsd = (sizeUsd * Number(market.decreasePositionBps)) / BPS;
  const maintenanceUsd = (sizeUsd * BPS) / Number(market.maxLeverageBps);
  const k = (collateralUsd - borrowFeeUsd - closeFeeUsd - maintenanceUsd) / sizeUsd;
  const liqPrice = Math.max(0, pos.side === "long" ? entryPrice * (1 - k) : entryPrice * (1 + k));
  return {
    venue: "jupiter",
    asset: market.asset,
    side: pos.side,
    sizeUsd,
    collateralUsd,
    entryPrice,
    liqPrice,
    leverage: sizeUsd / collateralUsd,
  };
}
