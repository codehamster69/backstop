// Live data layer: BackstopClient on NEXT_PUBLIC_CLUSTER, Jupiter Perps positions on mainnet.
// The SDK is imported lazily so the mock build and first paint never pay for it.

import { Connection, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, getAccount } from "@solana/spl-token";
import type { Asset, CoverQuote, PerpPosition, TouchMarketView } from "@backstop/core";
import { CLUSTER, RPC_URL } from "./config";
import { NotConnectedError, type CoverHolding, type DataLayer, type PaidCover, type PayoutStatus, type ProofUsage, type SpotPrices, type VaultView } from "./data";

export interface ChainWallet {
  publicKey: PublicKey;
  signTransaction: <T>(tx: T) => Promise<T>;
  signAllTransactions: <T>(txs: T[]) => Promise<T[]>;
}

const CACHE_MS = 14_000; // just under the 15s poll so every tick really refetches
const DEFAULT_RPC = { devnet: "https://api.devnet.solana.com", "mainnet-beta": "https://api.mainnet-beta.solana.com" };

type Sdk = typeof import("@backstop/sdk");
let sdkPromise: Promise<Sdk> | null = null;
const loadSdk = () => (sdkPromise ??= import("@backstop/sdk"));

/** Tiny TTL cache that also shares in-flight requests. The tab being hidden pauses refetching entirely. */
class Ttl<T> {
  private at = 0;
  private val?: Promise<T>;
  get(load: () => Promise<T>): Promise<T> {
    const hidden = typeof document !== "undefined" && document.visibilityState === "hidden";
    if (this.val && (hidden || Date.now() - this.at < CACHE_MS)) return this.val;
    this.at = Date.now();
    const p = load();
    this.val = p;
    p.catch(() => {
      if (this.val === p) this.val = undefined;
    });
    return p;
  }
  clear() {
    this.val = undefined;
  }
}

export class ChainData implements DataLayer {
  private readonly connection: Connection;
  private readonly markets = new Ttl<TouchMarketView[]>();
  private readonly vault = new Ttl<VaultView>();
  private readonly spots = new Ttl<SpotPrices>();
  private client?: Promise<InstanceType<Sdk["BackstopClient"]>>;

  constructor(
    private readonly owner: string | null,
    private readonly wallet: ChainWallet | null,
  ) {
    this.connection = new Connection(RPC_URL || DEFAULT_RPC[CLUSTER], "confirmed");
  }

  private async sdk() {
    const sdk = await loadSdk();
    this.client ??= Promise.resolve(
      new sdk.BackstopClient(
        this.connection,
        (this.wallet ?? sdk.readOnlyWallet(new PublicKey(this.owner ?? PublicKey.default.toBase58()))) as never,
        { cluster: CLUSTER },
      ),
    );
    return this.client;
  }

  /** The SDK client, for features that call the SDK directly (cover plans). */
  backstop() {
    return this.sdk();
  }

  private requireWallet() {
    if (!this.wallet) throw new NotConnectedError();
  }

  private invalidate() {
    this.markets.clear();
    this.vault.clear();
  }

  // ---- reads ---------------------------------------------------------------
  fetchTouchMarkets(filter?: { activeOnly?: boolean }): Promise<TouchMarketView[]> {
    return this.markets
      .get(async () => (await this.sdk()).fetchTouchMarkets())
      .then((all) => (filter?.activeOnly ? all.filter((m) => !m.resolved && !m.touched && m.endTs > Date.now() / 1000) : all));
  }

  fetchVault(): Promise<VaultView> {
    return this.vault.get(async () => {
      const sdk = await loadSdk();
      const client = await this.sdk();
      const v = await client.fetchVault();
      const vaultAddress = sdk.vaultUsdcAta((await client.fetchConfig()).collateralMint).toBase58();
      // The SDK view has no supply or allocation counters; derive what we can.
      return {
        ...v,
        vaultAddress,
        payoutReserveUsd: v.reserveUsd,
        payoutsOutstandingUsd: v.payoutsOutstandingUsd,
        depositCapUsd: v.depositCapUsd,
        totalShares: v.sharePrice > 0 ? v.tvlUsd / v.sharePrice : 0,
        activeAllocations: 0,
        ...(v.state === "live" ? { epochProgress: await this.epochProgress() } : {}),
      };
    });
  }

  /**
   * The chain stores no epoch start time, so progress is measured over the funded markets:
   * from the earliest start to the latest expiry among unsettled allocations.
   */
  private async epochProgress(): Promise<number | undefined> {
    const sdk = await loadSdk();
    const client = await this.sdk();
    const rows = await this.connection.getProgramAccounts(client.programId, { commitment: "confirmed" });
    const open = new Set<string>();
    for (const r of rows) {
      try {
        const a = sdk.decodeAllocation(r.account.data);
        if (!a.settled) open.add(a.pmMarket.toBase58());
      } catch {
        /* not an Allocation account */
      }
    }
    const funded = (await this.fetchTouchMarkets()).filter((m) => open.has(m.pmMarket));
    if (funded.length === 0) return undefined;
    const start = Math.min(...funded.map((m) => m.startTs));
    const end = Math.max(...funded.map((m) => m.endTs));
    return end > start ? Math.min(1, Math.max(0, (Date.now() / 1000 - start) / (end - start))) : undefined;
  }

  async fetchCovers(owner: PublicKey | string): Promise<CoverHolding[]> {
    return (await this.sdk()).fetchCovers(new PublicKey(owner.toString()));
  }

  async getPerpPositions(wallet: string): Promise<PerpPosition[]> {
    // Server route: public mainnet RPCs reject getProgramAccounts from browsers (HTTP 403).
    const friendly = "We could not read positions right now. Try again in a moment, or use Enter manually.";
    let res: Response;
    try {
      res = await fetch(`/api/positions?wallet=${encodeURIComponent(wallet)}`);
    } catch {
      throw new Error(friendly);
    }
    const body = (await res.json().catch(() => ({}))) as { positions?: PerpPosition[]; error?: string };
    if (!res.ok || !body.positions) throw new Error(body.error ?? friendly);
    return body.positions;
  }

  // ---- trader ----------------------------------------------------------------
  async quoteCover(market: TouchMarketView, tokens: number): Promise<CoverQuote> {
    return (await this.sdk()).quoteCover(market, tokens);
  }

  async maxCover(market: TouchMarketView, cap: number): Promise<number> {
    return (await this.sdk()).maxCoverTokens(market, cap);
  }

  /**
   * Checks the things that most often make a signed transaction fail, so the visitor gets a specific message before the wallet opens:
   * devnet SOL for fees and rent (each new market needs two token accounts) and enough test USDC.
   */
  private async preflight(needUsdc = 0): Promise<void> {
    const wallet = this.wallet!.publicKey;
    const lamports = await this.connection.getBalance(wallet, "confirmed").catch(() => null);
    if (lamports !== null && lamports < 10_000_000) {
      throw new Error("Your wallet has no devnet SOL for network fees. Get free devnet SOL at faucet.solana.com (choose Devnet), then try again.");
    }
    if (needUsdc > 0) {
      const have = await this.getUsdcBalance(wallet);
      if (have + 1e-6 < needUsdc) {
        throw new Error(`Your wallet has ${have.toFixed(2)} test USDC and this needs ${needUsdc.toFixed(2)}. Use Get test USDC at the top of the page, then try again.`);
      }
    }
  }

  async buyCover(quote: CoverQuote, maxSlippageBps: number, opts?: { autoPayout?: boolean }): Promise<string> {
    this.requireWallet();
    await this.preflight(quote.premiumUsd);
    const sig = await (await this.sdk()).buyCover(quote, maxSlippageBps, opts);
    this.invalidate();
    return sig;
  }

  async sellCover(market: TouchMarketView, tokens: number, maxSlippageBps: number): Promise<string> {
    this.requireWallet();
    await this.preflight();
    const sig = await (await this.sdk()).sellCover(market, tokens, maxSlippageBps);
    this.invalidate();
    return sig;
  }

  async claim(market: TouchMarketView): Promise<string> {
    this.requireWallet();
    await this.preflight();
    const sig = await (await this.sdk()).claim(market);
    this.invalidate();
    return sig;
  }

  async fetchPayoutStatus(market: TouchMarketView): Promise<PayoutStatus> {
    const s = await (await this.sdk()).fetchPayoutStatus(market, this.owner ? new PublicKey(this.owner) : undefined);
    return { balance: s.balance, delegated: s.delegated, payable: s.payable, reserveUsd: s.reserveUsd, payableNow: s.payableNow };
  }

  async payoutNow(market: TouchMarketView, tokens: number): Promise<string> {
    this.requireWallet();
    await this.preflight();
    const sig = await (await this.sdk()).payout(market, tokens);
    this.invalidate();
    return sig;
  }

  async fetchPaidCovers(owner: PublicKey | string): Promise<PaidCover[]> {
    const rows = await (await this.sdk()).fetchPaidCovers(new PublicKey(owner.toString()));
    return rows.map((r) => ({ market: r.market, usdc: r.usdc, tokens: r.tokens, signature: r.signature, time: r.time, automatic: r.delegated }));
  }

  // ---- underwriter -----------------------------------------------------------
  async vaultDeposit(usdc: number): Promise<string> {
    this.requireWallet();
    await this.preflight(usdc);
    const sig = await (await this.sdk()).vaultDeposit(usdc);
    this.invalidate();
    return sig;
  }

  async vaultWithdraw(shares: number): Promise<string> {
    this.requireWallet();
    await this.preflight();
    const sig = await (await this.sdk()).vaultWithdraw(shares);
    this.invalidate();
    return sig;
  }

  async getUsage(): Promise<ProofUsage> {
    const res = await fetch("/api/proof");
    if (!res.ok) throw new Error(`Usage unavailable (${res.status})`);
    return (await res.json()) as ProofUsage;
  }

  // ---- UI helpers --------------------------------------------------------------
  /** Spot prices come from a server route so the Hermes key never reaches the browser. */
  getSpotPrices(): Promise<SpotPrices> {
    return this.spots.get(async () => {
      const res = await fetch("/api/prices");
      if (!res.ok) throw new Error(`Price feed unavailable (${res.status})`);
      return (await res.json()) as Record<Asset, number>;
    });
  }

  async getUsdcBalance(owner: PublicKey | string): Promise<number> {
    const client = await this.sdk();
    const config = await client.fetchConfig();
    const ata = getAssociatedTokenAddressSync(config.collateralMint, new PublicKey(owner.toString()), true);
    try {
      return Number((await getAccount(this.connection, ata)).amount) / 1e6;
    } catch {
      return 0; // no token account yet
    }
  }

  /** Outstanding cover in USD: YES token supply of every open market (1 YES pays 1 USDC on a touch). */
  async getCoversOutstanding(): Promise<number> {
    const markets = (await this.fetchTouchMarkets()).filter((m) => !m.resolved);
    if (markets.length === 0) return 0;
    const pm = await ((await this.sdk()) as any).pm();
    const infos = await this.connection.getMultipleAccountsInfo(
      markets.map((m) => pm.yesMint(new PublicKey(m.pmMarket))),
    );
    const { MintLayout } = await import("@solana/spl-token");
    return infos.reduce((s, i) => s + (i ? Number(MintLayout.decode(i.data).supply) / 1e6 : 0), 0);
  }
}
