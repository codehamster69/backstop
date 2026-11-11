// In-memory fixtures behind the DataLayer interface. Holdings, balances and vault
// shares persist in localStorage so a page reload keeps the demo coherent.

import { PublicKey } from "@solana/web3.js";
import {
  touchProbability,
  barrierLadder,
  type Asset,
  type CoverQuote,
  type PerpPosition,
  type TouchMarketView,
} from "@backstop/core";
import { DEMO_WALLET, EMPTY_WALLET, SWAP_FEE } from "./constants";
import { NotConnectedError, type CoverHolding, type DataLayer, type PaidCover, type PayoutStatus, type ProofUsage, type SpotPrices, type VaultView } from "./data";

const SPOT: SpotPrices = { SOL: 148.32, BTC: 97_450, ETH: 3_412 };
const SIGMA: Record<Asset, number> = { SOL: 0.8, BTC: 0.5, ETH: 0.65 };
const TICK: Record<Asset, number> = { SOL: 0.5, BTC: 100, ETH: 5 };
const LADDER_STEPS = [0.05, 0.1, 0.15, 0.2, 0.3];
const DAY = 86_400;
const STORAGE_KEY = "backstop-mock-v1";
const START_USDC = 1_000;

// ---- deterministic helpers -------------------------------------------------

function hash32(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function fakeAddress(label: string): string {
  const bytes = new Uint8Array(32);
  let h = hash32(label);
  for (let i = 0; i < 32; i++) {
    h = Math.imul(h ^ (i + 0x9e37), 2654435761) >>> 0;
    bytes[i] = (h >>> 11) & 255;
  }
  return new PublicKey(bytes).toBase58();
}

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function fakeSignature(): string {
  let out = "";
  for (let i = 0; i < 88; i++) out += B58[Math.floor(Math.random() * B58.length)];
  return out;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

/** Most recent 08:00 UTC at or before t. */
function last0800(t: number): number {
  const dayStart = Math.floor(t / DAY) * DAY;
  return dayStart + 8 * 3600 > t ? dayStart - DAY + 8 * 3600 : dayStart + 8 * 3600;
}

// ---- market fixtures -------------------------------------------------------

function makeMarket(
  asset: Asset,
  direction: "down" | "up",
  barrier: number,
  endTs: number,
  now: number,
  over: Partial<TouchMarketView> = {},
): TouchMarketView {
  const label = `${asset}-${direction}-${barrier}-${endTs}`;
  const days = Math.max(0, (endTs - now) / DAY);
  const p = touchProbability(SPOT[asset], barrier, SIGMA[asset], days);
  const liquidityUsd = 600 + (hash32(label) % 2600);
  return {
    address: fakeAddress(`touch:${label}`),
    pmMarket: fakeAddress(`pm:${label}`),
    asset,
    direction,
    barrier,
    startTs: endTs - 7 * DAY,
    endTs,
    touched: false,
    resolved: false,
    yesPrice: Math.round(clamp(p * 0.96 + 0.01, 0.02, 0.97) * 1000) / 1000,
    liquidityUsd,
    ...over,
  };
}

export function buildMarkets(now: number): TouchMarketView[] {
  const e1 = last0800(now + 20 * 3600) + DAY; // always more than 20h ahead
  const expiries: Record<Asset, number[]> = {
    SOL: [e1, e1 + 2 * DAY, e1 + 6 * DAY],
    BTC: [e1, e1 + 6 * DAY],
    ETH: [e1 + 2 * DAY, e1 + 6 * DAY],
  };
  const out: TouchMarketView[] = [];
  for (const asset of ["SOL", "BTC", "ETH"] as Asset[]) {
    for (const endTs of expiries[asset]) {
      for (const { direction, barrier } of barrierLadder(SPOT[asset], LADDER_STEPS, TICK[asset])) {
        out.push(makeMarket(asset, direction, barrier, endTs, now));
      }
    }
  }
  const l0 = last0800(now);
  out.push(
    makeMarket("SOL", "down", 135, l0 - 2 * DAY, now, { touched: true, touchPrice: 134.6, touchTime: l0 - 2 * DAY - 5 * 3600, resolved: true, yesPrice: 1, liquidityUsd: 1_180 }),
    makeMarket("SOL", "up", 175, l0 - DAY, now, { resolved: true, yesPrice: 0, liquidityUsd: 940 }),
    makeMarket("BTC", "down", 92_000, e1, now, { touched: true, touchPrice: 91_870, touchTime: now - 3 * 3600, yesPrice: 0.97, liquidityUsd: 2_240 }),
    makeMarket("ETH", "down", 3_200, Math.floor(now / 60) * 60 - 900, now, { yesPrice: 0.02, liquidityUsd: 1_420 }),
  );
  return out;
}

// ---- perp position fixtures ------------------------------------------------

function mkPosition(
  asset: Asset,
  side: "long" | "short",
  sizeUsd: number,
  collateralUsd: number,
  liqDistFromSpot: number,
  entryOffset: number,
): PerpPosition {
  const spot = SPOT[asset];
  const sign = side === "long" ? 1 : -1;
  return {
    venue: "jupiter",
    asset,
    side,
    sizeUsd,
    collateralUsd,
    entryPrice: round(spot * (1 + sign * entryOffset)),
    liqPrice: round(spot * (1 - sign * liqDistFromSpot)),
    leverage: Math.round((sizeUsd / collateralUsd) * 10) / 10,
  };
}
const round = (x: number) => Math.round(x * 100) / 100;

const TEMPLATES: PerpPosition[] = [
  mkPosition("SOL", "long", 4_500, 900, 0.165, -0.03),
  mkPosition("BTC", "short", 12_000, 2_400, 0.171, 0.02),
  mkPosition("ETH", "long", 7_500, 300, 0.035, -0.01),
  mkPosition("SOL", "short", 2_000, 400, 0.17, 0.04),
  mkPosition("BTC", "long", 20_000, 4_000, 0.18, -0.05),
];

// ---- persisted state -------------------------------------------------------

interface State {
  holdings: Record<string, Record<string, number>>; // owner -> market address -> tokens
  usdc: Record<string, number>;
  userShares: Record<string, number>;
  tvlUsd: number;
  totalShares: number;
  vaultState: "open" | "live";
}

const SHARE_PRICE_BASE = 1.0342;

function freshState(): State {
  const totalShares = 17_810.4;
  return {
    holdings: {},
    usdc: {},
    userShares: {},
    tvlUsd: Math.round(totalShares * SHARE_PRICE_BASE * 100) / 100,
    totalShares,
    vaultState: "open",
  };
}

let memoryState: State | null = null;

function loadState(): State {
  if (memoryState) return memoryState;
  let s: State | null = null;
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    if (raw) s = JSON.parse(raw) as State;
  } catch {
    s = null;
  }
  memoryState = s ?? freshState();
  return memoryState;
}

function saveState(): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(STORAGE_KEY, JSON.stringify(memoryState));
  } catch {
    // storage unavailable: state lives in memory only
  }
}

let failNextMessage: string | null = null;

declare global {
  interface Window {
    __backstopMock?: {
      failNext(message?: string): void;
      setVaultState(s: "open" | "live"): void;
      reset(): void;
    };
  }
}

if (typeof window !== "undefined") {
  window.__backstopMock = {
    failNext(message = "Transaction simulation failed: custom program error 0x1771") {
      failNextMessage = message;
    },
    setVaultState(s) {
      loadState().vaultState = s;
      saveState();
    },
    reset() {
      memoryState = freshState();
      saveState();
    },
  };
}

// ---- pricing ---------------------------------------------------------------

export function priceCover(market: TouchMarketView, tokens: number): CoverQuote {
  const p = clamp(market.yesPrice, 0.005, 0.99);
  const impact = Math.min(0.5, (tokens * p) / (market.liquidityUsd * 4));
  const avgPrice = Math.min(0.99, p * (1 + impact));
  return {
    market,
    tokens,
    premiumUsd: (tokens * avgPrice) / (1 - SWAP_FEE),
    avgPrice,
    priceImpact: avgPrice / p - 1,
  };
}

// ---- MockData --------------------------------------------------------------

export class MockData implements DataLayer {
  private readonly owner: string | null;
  private readonly delay: number;
  private markets: TouchMarketView[] | null = null;

  constructor(owner: string | null, delayMs = 500) {
    this.owner = owner;
    this.delay = delayMs;
  }

  private all(): TouchMarketView[] {
    if (!this.markets) this.markets = buildMarkets(nowSec());
    return this.markets;
  }

  private requireOwner(): string {
    if (!this.owner) throw new NotConnectedError();
    return this.owner;
  }

  /** Simulated network time, plus the one-shot failure hook used by tests. */
  private async tx(): Promise<void> {
    await sleep(this.delay);
    if (failNextMessage) {
      const m = failNextMessage;
      failNextMessage = null;
      throw new Error(m);
    }
  }

  private seed(owner: string): void {
    const s = loadState();
    if (s.holdings[owner]) return;
    s.holdings[owner] = {};
    s.usdc[owner] = START_USDC;
    s.userShares[owner] = 0;
    if (owner === DEMO_WALLET) {
      const ms = this.all();
      const find = (f: (m: TouchMarketView) => boolean) => ms.find(f);
      const pick: [TouchMarketView | undefined, number][] = [
        [find((m) => m.asset === "SOL" && m.barrier === 135 && m.resolved), 40],
        [find((m) => m.asset === "SOL" && m.barrier === 175 && m.resolved), 25],
        [find((m) => m.asset === "BTC" && m.touched && !m.resolved), 60],
        [find((m) => m.asset === "ETH" && m.barrier === 3_200 && !m.resolved), 30],
        [find((m) => m.asset === "SOL" && m.direction === "down" && !m.resolved && !m.touched && m.barrier === 133.5), 50],
      ];
      for (const [m, tokens] of pick) if (m) s.holdings[owner]![m.address] = tokens;
      s.userShares[owner] = 250;
    }
    saveState();
  }

  async fetchTouchMarkets(filter?: { activeOnly?: boolean }): Promise<TouchMarketView[]> {
    await sleep(this.delay / 2);
    const now = nowSec();
    const ms = this.all();
    return filter?.activeOnly ? ms.filter((m) => !m.resolved && !m.touched && m.endTs > now) : ms;
  }

  async getUsage(): Promise<ProofUsage> {
    await sleep(this.delay / 2);
    return {
      buys: 41, sells: 9, volumeUsd: 3120.5, wallets: 17, outsideWallets: 12, outsideSwaps: 33,
      claims: 3, paidUsd: 842.19, resolveSigs: {}, asOf: new Date().toISOString(),
    };
  }

  async fetchVault(): Promise<VaultView> {
    await sleep(this.delay / 2);
    const s = loadState();
    const sharePrice = s.tvlUsd / s.totalShares;
    return {
      state: s.vaultState,
      epoch: 7,
      tvlUsd: s.tvlUsd,
      sharePrice,
      userShares: this.owner ? (this.seed(this.owner), s.userShares[this.owner] ?? 0) : 0,
      totalShares: s.totalShares,
      activeAllocations: s.vaultState === "live" ? 12 : 0,
      epochHistory: [
        { epoch: 1, returnPct: 0.9 },
        { epoch: 2, returnPct: 2.4 },
        { epoch: 3, returnPct: -3.1 },
        { epoch: 4, returnPct: 1.8 },
        { epoch: 5, returnPct: 0.6 },
        { epoch: 6, returnPct: 2.1 },
      ],
    };
  }

  async fetchCovers(owner: PublicKey | string): Promise<CoverHolding[]> {
    await sleep(this.delay / 2);
    const key = typeof owner === "string" ? owner : owner.toBase58();
    this.seed(key);
    const held = loadState().holdings[key] ?? {};
    const out: CoverHolding[] = [];
    for (const m of this.all()) {
      const tokens = held[m.address];
      if (!tokens || tokens <= 0) continue;
      const unit = m.resolved ? (m.touched ? 1 : 0) : m.yesPrice;
      out.push({ market: m, tokens, valueUsd: tokens * unit });
    }
    return out;
  }

  async getPerpPositions(wallet: string): Promise<PerpPosition[]> {
    await sleep(this.delay);
    try {
      new PublicKey(wallet);
    } catch {
      throw new Error("That is not a valid Solana address.");
    }
    if (wallet === EMPTY_WALLET) return [];
    if (wallet === DEMO_WALLET) return [TEMPLATES[0]!, TEMPLATES[1]!, TEMPLATES[2]!].map((p) => ({ ...p }));
    const h = hash32(wallet);
    const first = TEMPLATES[h % TEMPLATES.length]!;
    const second = TEMPLATES[(h >>> 3) % TEMPLATES.length]!;
    return (first === second ? [first] : [first, second]).map((p) => ({ ...p }));
  }

  async quoteCover(market: TouchMarketView, tokens: number): Promise<CoverQuote> {
    await sleep(120);
    if (!(tokens > 0)) throw new Error("Cover amount must be positive.");
    return priceCover(market, tokens);
  }

  async maxCover(_market: TouchMarketView, cap: number): Promise<number> {
    return cap;
  }

  async buyCover(quote: CoverQuote, maxSlippageBps: number, _opts?: { autoPayout?: boolean }): Promise<string> {
    const owner = this.requireOwner();
    this.seed(owner);
    await this.tx();
    const s = loadState();
    const fresh = priceCover(quote.market, quote.tokens);
    if (fresh.premiumUsd > quote.premiumUsd * (1 + maxSlippageBps / 10_000)) {
      throw new Error("Slippage exceeded: the price moved more than your tolerance. Re-quote and try again.");
    }
    const bal = s.usdc[owner] ?? 0;
    if (bal < fresh.premiumUsd) {
      throw new Error(`Insufficient test USDC: need ${fresh.premiumUsd.toFixed(2)}, have ${bal.toFixed(2)}.`);
    }
    s.usdc[owner] = bal - fresh.premiumUsd;
    const h = (s.holdings[owner] ??= {});
    h[quote.market.address] = (h[quote.market.address] ?? 0) + quote.tokens;
    saveState();
    return fakeSignature();
  }

  async sellCover(market: TouchMarketView, tokens: number, maxSlippageBps: number): Promise<string> {
    const owner = this.requireOwner();
    this.seed(owner);
    await this.tx();
    void maxSlippageBps;
    if (market.resolved) throw new Error("This market is resolved. Claim instead of selling.");
    const s = loadState();
    const h = (s.holdings[owner] ??= {});
    const have = h[market.address] ?? 0;
    if (tokens > have + 1e-9) throw new Error(`You hold ${have.toFixed(2)} cover tokens, not ${tokens.toFixed(2)}.`);
    const q = priceCover(market, tokens);
    const proceeds = tokens * (market.yesPrice * (1 - q.priceImpact)) * (1 - SWAP_FEE);
    h[market.address] = have - tokens;
    if (h[market.address]! <= 1e-9) delete h[market.address];
    s.usdc[owner] = (s.usdc[owner] ?? 0) + proceeds;
    saveState();
    return fakeSignature();
  }

  async fetchPayoutStatus(market: TouchMarketView): Promise<PayoutStatus> {
    await sleep(this.delay / 2);
    const key = this.owner ?? "";
    if (key) this.seed(key);
    const balance = loadState().holdings[key]?.[market.address] ?? 0;
    return { balance, delegated: balance, payable: market.touched && !market.resolved, reserveUsd: 600, payableNow: market.touched && !market.resolved ? balance : 0 };
  }

  async payoutNow(market: TouchMarketView, tokens: number): Promise<string> {
    const owner = this.requireOwner();
    this.seed(owner);
    await this.tx();
    if (!market.touched || market.resolved) throw new Error("This cover is not payable at the touch right now.");
    const s = loadState();
    const h = (s.holdings[owner] ??= {});
    const have = h[market.address] ?? 0;
    if (tokens > have + 1e-9) throw new Error(`You hold ${have.toFixed(2)} cover tokens, not ${tokens.toFixed(2)}.`);
    s.usdc[owner] = (s.usdc[owner] ?? 0) + tokens;
    h[market.address] = have - tokens;
    if (h[market.address]! <= 1e-9) delete h[market.address];
    saveState();
    return fakeSignature();
  }

  async fetchPaidCovers(_owner: PublicKey | string): Promise<PaidCover[]> {
    await sleep(this.delay / 2);
    return [];
  }

  async claim(market: TouchMarketView): Promise<string> {
    const owner = this.requireOwner();
    this.seed(owner);
    await this.tx();
    if (!market.resolved) throw new Error("This market is not resolved yet.");
    const s = loadState();
    const h = (s.holdings[owner] ??= {});
    const have = h[market.address] ?? 0;
    if (have <= 0) throw new Error("Nothing to claim for this market.");
    if (!market.touched) throw new Error("Resolved NO: this cover expired worthless.");
    s.usdc[owner] = (s.usdc[owner] ?? 0) + have;
    delete h[market.address];
    saveState();
    return fakeSignature();
  }

  async vaultDeposit(usdc: number): Promise<string> {
    const owner = this.requireOwner();
    this.seed(owner);
    await this.tx();
    const s = loadState();
    if (s.vaultState !== "open") throw new Error("Deposits are closed while an epoch is live.");
    if (!(usdc > 0)) throw new Error("Enter an amount above zero.");
    const bal = s.usdc[owner] ?? 0;
    if (bal < usdc) throw new Error(`Insufficient test USDC: need ${usdc.toFixed(2)}, have ${bal.toFixed(2)}.`);
    const shares = (usdc * s.totalShares) / s.tvlUsd;
    s.usdc[owner] = bal - usdc;
    s.userShares[owner] = (s.userShares[owner] ?? 0) + shares;
    s.totalShares += shares;
    s.tvlUsd += usdc;
    saveState();
    return fakeSignature();
  }

  async vaultWithdraw(shares: number): Promise<string> {
    const owner = this.requireOwner();
    this.seed(owner);
    await this.tx();
    const s = loadState();
    if (s.vaultState !== "open") throw new Error("Withdrawals are closed while an epoch is live.");
    const have = s.userShares[owner] ?? 0;
    if (!(shares > 0)) throw new Error("Enter an amount above zero.");
    if (shares > have + 1e-9) throw new Error(`You hold ${have.toFixed(2)} shares, not ${shares.toFixed(2)}.`);
    const usdc = (shares * s.tvlUsd) / s.totalShares;
    s.userShares[owner] = have - shares;
    s.totalShares -= shares;
    s.tvlUsd -= usdc;
    s.usdc[owner] = (s.usdc[owner] ?? 0) + usdc;
    saveState();
    return fakeSignature();
  }

  async getSpotPrices(): Promise<SpotPrices> {
    await sleep(60);
    return { ...SPOT };
  }

  async getUsdcBalance(owner: PublicKey | string): Promise<number> {
    const key = typeof owner === "string" ? owner : owner.toBase58();
    this.seed(key);
    return loadState().usdc[key] ?? 0;
  }
}

