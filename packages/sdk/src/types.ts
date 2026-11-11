import type { PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import type { Asset, Direction } from "@backstop/core";

/** Same shape as wallet-adapter's `AnchorWallet`. */
export interface AnchorWallet {
  publicKey: PublicKey;
  signTransaction<T extends Transaction | VersionedTransaction>(tx: T): Promise<T>;
  signAllTransactions<T extends Transaction | VersionedTransaction>(txs: T[]): Promise<T[]>;
}

export interface ClientOptions {
  cluster: "devnet" | "mainnet-beta";
  /** Override the Backstop program id (defaults to the id in the IDL). */
  programId?: PublicKey;
  /** Clock in unix seconds. Defaults to wall time; tests against a simulated clock override it. */
  now?: () => number;
  /** Commitment for reads and confirmation. Defaults to "confirmed". */
  commitment?: "processed" | "confirmed" | "finalized";
}

export interface VaultView {
  state: "open" | "live";
  epoch: number;
  tvlUsd: number;
  sharePrice: number;
  userShares: number;
  /** Liquid vault USDC, the pool that pays covers at the touch. */
  reserveUsd: number;
  /** YES the vault bought at the touch and has not yet collected from pm-AMM (1 USDC each). */
  payoutsOutstandingUsd: number;
  /** Largest vault value deposits may reach, in USDC; 0 = no cap (or risk limits not set yet). */
  depositCapUsd: number;
}

/** What a holder can expect for a market's cover right now (all amounts in tokens = USDC). */
export interface PayoutStatus {
  /** YES held by the owner in this market. */
  balance: number;
  /** YES that Backstop is allowed to pay out on the owner's behalf (0 when not delegated). */
  delegated: number;
  /** The market has touched and is not resolved: payout is possible now. */
  payable: boolean;
  /** Vault USDC available for payouts right now. */
  reserveUsd: number;
  /** Tokens that can be paid now given the balance and the reserve (after any payout fee). */
  payableNow: number;
  /** Payout fee in basis points. */
  feeBps: number;
}

/** A payout that already happened for this owner and market. */
export interface PaidCover {
  market: import("@backstop/core").TouchMarketView;
  /** USDC received. */
  usdc: number;
  /** YES tokens sold to the vault. */
  tokens: number;
  signature: string;
  time: number;
  /** True when the keeper paid it through the delegation (no click). */
  delegated: boolean;
}

export interface BuyCoverOptions {
  /** Approve Backstop to pay this cover to the wallet at the touch. Default true. */
  autoPayout?: boolean;
}

export interface CreateTouchMarketParams {
  asset: Asset;
  direction: Direction;
  barrier: number;
  endTs: number;
  initialPriceBps: number;
  /** Optional explicit pm-AMM market id. Defaults to the next free id (see `createTouchMarket`). */
  marketId?: bigint;
  /**
   * A posted Pyth `PriceUpdateV2` for the asset, fully verified and at most 120 s old, with the
   * price on the safe side of the barrier. Required by the program since UP01.
   */
  priceUpdate?: import("@solana/web3.js").PublicKey;
}

/** An unsent `create_touch_market` instruction and the addresses it will create. */
export interface CreateTouchMarketIx {
  instruction: import("@solana/web3.js").TransactionInstruction;
  touchMarket: import("@solana/web3.js").PublicKey;
  pmMarket: import("@solana/web3.js").PublicKey;
}

export interface CoverPosition {
  market: import("@backstop/core").TouchMarketView;
  tokens: number;
  valueUsd: number;
}
