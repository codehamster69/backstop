import type { PublicKey } from "@solana/web3.js";
import type { Asset, Direction, TouchMarketView } from "@backstop/core";

export type { Asset, Direction, TouchMarketView };

export type LiquiditySourceKind = "wallet" | "vault";

export interface KeeperConfig {
  assets: Asset[];
  pctSteps: number[];
  /** Per-asset override of `pctSteps` (thinner books list fewer lines). */
  assetPctSteps: Partial<Record<Asset, number[]>>;
  expirySchedule: "daily" | "weekly";
  /** How many consecutive daily expiries to keep listed (>= 6h away each). */
  dailyAhead: number;
  /** Extra weekly set (Friday 08:00Z) with its own distances; empty = none. */
  weeklyPctSteps: number[];
  liquidityPerMarketUsdc: number;
  /** Optional USDC per market by distance from spot (e.g. 0.05 -> 60); the nearest listed distance wins. */
  liquidityByPct: Record<number, number>;
  /** Funds the main product (daily markets). */
  liquiditySource: LiquiditySourceKind;
  /** Funds the weekly set. Kept apart from the vault so a daily epoch can close while weeklies are still open. */
  weeklyLiquiditySource: LiquiditySourceKind;
  dryRun: boolean;
  /** Demo line: one short SOL "down" market kept rolling just beyond spot so a visitor can watch a real touch. 0 = off. */
  demoLineMinutes: number;
  /** Minimum minutes between the start of one demo line and the next (each market costs ~0.036 SOL rent). 0 = no limit. */
  demoLineCooldownMinutes: number;
  /** Distance of the demo line from spot, as a fraction (0.003 = 0.3%). */
  demoLinePct: number;
  /** USDC seeded into each demo line from the keeper wallet. */
  demoLineUsdc: number;
  /** pm-AMM devnet mUSDC faucet (1,000 per wallet per hour). When set, the keeper tops itself up before seeding a demo line. */
  musdcFaucetUrl: string;
  /** Rungs whose fair seed price is below this (bps) are not listed (HW02). 0 = no floor. */
  minSeedPriceBps: number;
  /** Smallest time-to-expiry (seconds) a new ladder may have. */
  minLeadSecs: number;
  /** Do not top up markets that expire sooner than this. */
  minFundLeadSecs: number;
}

/**
 * The slice of `BackstopClient` the keeper uses. `BackstopClient` satisfies it (through
 * `adapter.ts`), and tests pass a mock.
 */
export interface KeeperClient {
  fetchConfig(): Promise<{ graceSecs: number }>;
  fetchTouchMarkets(): Promise<TouchMarketView[]>;
  fetchTouchMarket(touchMarket: PublicKey): Promise<{ touched: boolean; resolved: boolean }>;
  createTouchMarket(p: {
    asset: Asset;
    direction: Direction;
    barrier: number;
    endTs: number;
    initialPriceBps: number;
    /** Base64 Hermes update that the program verifies; must be fresh (<= 120 s). */
    priceUpdateBase64: string;
    /** An already-posted `PriceUpdateV2` account (on-chain fallback); used instead of posting `priceUpdateBase64`. */
    priceAccount?: string;
  }): Promise<{ touchMarket: PublicKey; pmMarket: PublicKey }>;
  resolve(touchMarket: PublicKey): Promise<string>;
  sweepFees(): Promise<string>;
  /** USDC sitting in the MarketAuthority's ATA (creator fees waiting to be swept). */
  feeBalanceUsd(): Promise<number>;
  /** SOL in the keeper wallet. */
  walletSolBalance(): Promise<number>;
  /** USDC in the keeper wallet. */
  walletUsdcBalance(): Promise<number>;
  /** Wallet path: deposit USDC from the keeper wallet into the pm-AMM market. */
  depositLiquidity(pmMarket: PublicKey, usdc: number): Promise<string>;
  // vault module (SPEC section 4.2)
  fetchVault(): Promise<{ state: "open" | "live"; epoch: number; tvlUsd: number; reserveUsd?: number; activeAllocations?: number }>;
  startEpoch(): Promise<string>;
  allocate(pmMarket: PublicKey, usdc: number): Promise<string>;
  settle(pmMarket: PublicKey): Promise<string>;
  endEpoch(): Promise<string>;
  /** Risk limits set by `set_risk_params`; null before it has run. */
  fetchRisk(): Promise<{ reserveBps: number; maxAllocationBps: number } | null>;
  // payout at the touch (UP01)
  /** Liquid vault USDC, the pool that pays covers at the touch. */
  reserveUsd(): Promise<number>;
  /** Holders of the market's YES that delegated to `PayoutAuthority`, largest first. */
  fetchDelegatedHolders(pmMarket: PublicKey): Promise<{ owner: PublicKey; tokens: number }[]>;
  /** Buys `tokens` YES from `holder` (delegated) at 1 USDC each. */
  payout(pmMarket: PublicKey, tokens: number, holder: PublicKey): Promise<string>;
  /** Pm-AMM markets where the vault bought YES and has not collected yet. */
  fetchUncollectedPayouts(): Promise<PublicKey[]>;
  /** YES positions a wallet holds (HW05 alerts). */
  fetchCovers?(owner: PublicKey): Promise<{ market: TouchMarketView; tokens: number }[]>;
  collectPayout(pmMarket: PublicKey): Promise<string>;
  // keep me covered (HW04); optional so mocks and older adapters still type-check
  /** Every cover plan (active or not). */
  fetchPlans?(): Promise<import("@backstop/sdk").PlanView[]>;
  /** Sizes, posts `priceUpdateBase64` and renews; null when no premium fits the plan's caps. */
  /** `priceAccount` (an already-posted PriceUpdateV2) wins over posting `priceUpdateBase64`. */
  renewPlan?(plan: import("@backstop/sdk").PlanView, market: TouchMarketView, priceUpdateBase64: string, priceAccount?: string): Promise<{ premiumUsd: number; signatures: string[] } | null>;
  /** YES the plan holds in `markets`. */
  fetchPlanHoldings?(plan: import("@backstop/sdk").PlanView, markets: TouchMarketView[]): Promise<{ market: TouchMarketView; tokens: number }[]>;
  /** Pays `tokens` of the plan's touched YES to the plan owner. */
  payoutPlan?(plan: import("@backstop/sdk").PlanView, pmMarket: PublicKey, tokens: number): Promise<string>;
  /** HW02: simulates a small cover buy from the keeper wallet; "insolvent" when pm-AMM's solvency guard rejects it. */
  buyCheck?(pmMarket: PublicKey): Promise<"ok" | "insolvent" | "other">;
  /** HW02: transfers `usdc` from the keeper wallet into the pm-AMM market's vault (solvency cushion). */
  topUpPool?(pmMarket: PublicKey, usdc: number): Promise<string>;
  /** Optional: null when the vault has no allocation for this market. Absent until the SDK offers it. */
  fetchAllocation?(pmMarket: PublicKey): Promise<{ settled: boolean } | null>;
}

export interface PriceUpdate {
  /** Base64 Hermes update, ready for `postAndRecordTouch`. */
  base64: string;
  price: number;
  publishTime: number;
  /** Set when the price is an already-posted `PriceUpdateV2` account (nothing to post; `base64` is empty). */
  account?: string;
  /** Which source served it ("hermes", "pyth-onchain"). */
  source?: string;
}

export interface PriceSource {
  latest(asset: Asset): Promise<PriceUpdate>;
  /** The update published at (or right after) `ts`. */
  at(asset: Asset, ts: number): Promise<PriceUpdate | null>;
}

export interface Candle {
  t: number;
  low: number;
  high: number;
  close: number;
}

export interface HistorySource {
  /** Candles with `resolutionMinutes` (1 or 60) between `from` and `to` (unix seconds). */
  candles(asset: Asset, resolutionMinutes: 1 | 60, from: number, to: number): Promise<Candle[]>;
}

export interface Logger {
  info(msg: string, extra?: Record<string, unknown>): void;
  warn(msg: string, extra?: Record<string, unknown>): void;
  error(msg: string, extra?: Record<string, unknown>): void;
}

/** In-memory hints that make the long-running loop cheaper. Losing them is always safe. */
export interface KeeperState {
  /** TouchMarket address -> last scanned unix second, for `catchUp`. */
  scanned: Map<string, number>;
  /** Unix seconds of the last keepBuyable sweep (memory only). */
  lastBuyableCheck?: number;
  /** Resolved markets whose vault allocation is settled or absent (memory only). */
  settled?: Set<string>;
  /** Unix seconds of the last faucet request (memory only). */
  lastFaucetAt?: number;
  /** Filled by `tick`; read by the health endpoint. */
  health?: import("./health.js").HealthTracker;
  /** Markets already announced by `publishFeed`. */
  feed?: { touched: Set<string>; resolved: Set<string>; primed: boolean };
}

export interface KeeperDeps {
  client: KeeperClient;
  prices: PriceSource;
  history: HistorySource;
  config: KeeperConfig;
  log: Logger;
  /** Posts Hermes updates and calls `record_touch` (or reads the posted `account` directly); returns signatures. */
  postTouch(touchMarket: PublicKey, updatesBase64: string[], account?: string): Promise<string[]>;
  now(): number;
  state: KeeperState;
  /** Optional public feed (Telegram channel); absent when TELEGRAM_* env is not set. */
  feed?: import("./feed.js").FeedSink | null;
  /** Personal Telegram alerts; absent when TELEGRAM_BOT_TOKEN is not set. */
  alerts?: import("./alerts/service.js").AlertsService | null;
  /** FN02: hackathon-window numbers behind the site's /proof page; absent for one-off ticks and when STATS_ENABLED=0. */
  stats?: import("./stats.js").StatsService | null;
  /** Keeper wallet address, shown by /health. */
  walletAddress?: string;
  /** Live RPC and price-source state, shown by /health (HW02). */
  sources?: {
    rpc: import("./rpc.js").RpcState;
    prices: import("./prices.js").PriceSourceStatus;
  };
}

export interface JobResult {
  job: string;
  done: number;
  skipped: number;
  failed: number;
}
