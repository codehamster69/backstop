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

export interface CoverPosition {
  market: import("@backstop/core").TouchMarketView;
  tokens: number;
  valueUsd: number;
}
