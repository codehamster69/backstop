// The only door between the UI and the world. Method names and types mirror
// BackstopClient (docs/SPEC.md section 6) plus getPerpPositions (section 7), so
// WP09 swaps MockData for a real implementation by changing getData() only.
//
// Differences from BackstopClient, all additive:
//  - fetchCovers takes the owner as a base58 string-or-PublicKey (UI holds strings).
//  - VaultView.state is "open" | "live"; epochHistory is optional.
//  - getSpotPrices and getUsdcBalance are UI helpers the SDK does not define yet.

import type { PublicKey } from "@solana/web3.js";
import type { Asset, CoverQuote, PerpPosition, TouchMarketView } from "@backstop/core";
import { DATA_MODE } from "./config";
import { MockData } from "./mock";
import type { ChainWallet } from "./chain";
import { LazyChainData } from "./lazy";

export interface VaultView {
  state: "open" | "live";
  epoch: number;
  tvlUsd: number;
  sharePrice: number; // USDC per share
  userShares: number;
  /** Vault USDC account, for the explorer link. Live layer only. */
  vaultAddress?: string;
  /** USDC held back to pay touched covers (UP01). Absent until the program has one. */
  payoutReserveUsd?: number;
  /** Touched cover the vault already bought and has not yet collected from pm-AMM. */
  payoutsOutstandingUsd?: number;
  /** Largest vault value deposits may reach in USDC; 0 or absent = no cap. */
  depositCapUsd?: number;
  totalShares: number;
  activeAllocations: number;
  /** 0..1 progress of the live epoch, derived from its funded markets. Absent when unknown. */
  epochProgress?: number;
  /** Realised return of past epochs, newest last. Optional: the UI hides it when absent. */
  epochHistory?: { epoch: number; returnPct: number }[];
}

/** What the wallet's cover in a touched market can get paid right now (live layer; amounts in tokens = USDC). */
export interface PayoutStatus {
  balance: number;
  /** Tokens Backstop may pay out on the wallet's behalf (0 = the wallet opted out). */
  delegated: number;
  payable: boolean;
  reserveUsd: number;
  /** Tokens payable right now given the balance and the reserve. */
  payableNow: number;
}

/** A cover that was paid at the touch. */
export interface PaidCover {
  market: TouchMarketView;
  usdc: number;
  tokens: number;
  signature: string;
  /** Unix seconds. */
  time: number;
  /** True when the keeper paid it through the delegation, without a click. */
  automatic: boolean;
}

export interface CoverHolding {
  market: TouchMarketView;
  tokens: number;
  valueUsd: number;
}

/** Usage and settlement facts that need transaction history (server-side scan). */
export interface ProofUsage {
  /** Covers sold = pm-AMM buys. */
  buys: number;
  sells: number;
  volumeUsd: number;
  wallets: number;
  /** Wallets, swaps that are not the project's own. */
  outsideWallets: number;
  outsideSwaps: number;
  /** Claims paid on markets that touched, and the USDC they received. */
  claims: number;
  paidUsd: number;
  /** Resolve transaction per TouchMarket address. */
  resolveSigs: Record<string, string>;
  asOf: string;
}

export type SpotPrices = Record<Asset, number>;

export interface DataLayer {
  // reads
  fetchTouchMarkets(filter?: { activeOnly?: boolean }): Promise<TouchMarketView[]>;
  fetchVault(): Promise<VaultView>;
  fetchCovers(owner: PublicKey | string): Promise<CoverHolding[]>;
  getPerpPositions(wallet: string): Promise<PerpPosition[]>;
  // trader
  quoteCover(market: TouchMarketView, tokens: number): Promise<CoverQuote>;
  /** Most cover (USDC paid on a touch) the market can fill right now, capped at `cap`. */
  maxCover(market: TouchMarketView, cap: number): Promise<number>;
  /** `autoPayout` (default true) lets Backstop pay this cover to the wallet when the line is touched. */
  buyCover(quote: CoverQuote, maxSlippageBps: number, opts?: { autoPayout?: boolean }): Promise<string>;
  sellCover(market: TouchMarketView, tokens: number, maxSlippageBps: number): Promise<string>;
  claim(market: TouchMarketView): Promise<string>;
  fetchPayoutStatus(market: TouchMarketView): Promise<PayoutStatus>;
  /** "Get paid now": sells `tokens` touched cover to the vault at 1 USDC each. */
  payoutNow(market: TouchMarketView, tokens: number): Promise<string>;
  /** Covers already paid at the touch, newest first. Scans transactions, so call it rarely. */
  fetchPaidCovers(owner: PublicKey | string): Promise<PaidCover[]>;
  // underwriter
  vaultDeposit(usdc: number): Promise<string>;
  vaultWithdraw(shares: number): Promise<string>;
  // UI helpers
  getSpotPrices(): Promise<SpotPrices>;
  getUsdcBalance(owner: PublicKey | string): Promise<number>;
  getUsage(): Promise<ProofUsage>;
  /** Live layer only: the SDK's BackstopClient (cover plans call the SDK directly). */
  backstop?(): Promise<import("@backstop/sdk").BackstopClient>;
  /** Live layer only: USD of cover outstanding across open markets. */
  getCoversOutstanding?(): Promise<number>;
}

export class NotConnectedError extends Error {
  constructor() {
    super("Connect a wallet to continue.");
    this.name = "NotConnectedError";
  }
}

/** `owner` is the connected wallet's base58 address, or null when none is connected. */
export function getData(owner: string | null, wallet: ChainWallet | null = null): DataLayer {
  if (DATA_MODE === "live") return new LazyChainData(owner, wallet);
  return new MockData(owner);
}
