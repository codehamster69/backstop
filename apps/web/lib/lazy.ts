// Defers the live chain code (spl-token helpers, SDK glue) until the first call, so mock mode and the
// first paint do not ship it. The real work stays in ChainData.

import type { PublicKey } from "@solana/web3.js";
import type { CoverQuote, PerpPosition, TouchMarketView } from "@backstop/core";
import type { ChainData, ChainWallet } from "./chain";
import type { CoverHolding, DataLayer, PaidCover, PayoutStatus, ProofUsage, SpotPrices, VaultView } from "./data";

export class LazyChainData implements DataLayer {
  private inner?: Promise<ChainData>;

  constructor(
    private readonly owner: string | null,
    private readonly wallet: ChainWallet | null,
  ) {}

  private chain(): Promise<ChainData> {
    return (this.inner ??= import("./chain").then((m) => new m.ChainData(this.owner, this.wallet)));
  }

  backstop() {
    return this.chain().then((c) => c.backstop());
  }
  fetchTouchMarkets(filter?: { activeOnly?: boolean }): Promise<TouchMarketView[]> {
    return this.chain().then((c) => c.fetchTouchMarkets(filter));
  }
  async getUsage(): Promise<ProofUsage> {
    const res = await fetch("/api/proof");
    if (!res.ok) throw new Error(`Usage unavailable (${res.status})`);
    return (await res.json()) as ProofUsage;
  }
  fetchVault(): Promise<VaultView> {
    return this.chain().then((c) => c.fetchVault());
  }
  fetchCovers(owner: PublicKey | string): Promise<CoverHolding[]> {
    return this.chain().then((c) => c.fetchCovers(owner));
  }
  getPerpPositions(wallet: string): Promise<PerpPosition[]> {
    return this.chain().then((c) => c.getPerpPositions(wallet));
  }
  quoteCover(market: TouchMarketView, tokens: number): Promise<CoverQuote> {
    return this.chain().then((c) => c.quoteCover(market, tokens));
  }
  maxCover(market: TouchMarketView, cap: number): Promise<number> {
    return this.chain().then((c) => c.maxCover(market, cap));
  }
  buyCover(quote: CoverQuote, maxSlippageBps: number, opts?: { autoPayout?: boolean }): Promise<string> {
    return this.chain().then((c) => c.buyCover(quote, maxSlippageBps, opts));
  }
  fetchPayoutStatus(market: TouchMarketView): Promise<PayoutStatus> {
    return this.chain().then((c) => c.fetchPayoutStatus(market));
  }
  payoutNow(market: TouchMarketView, tokens: number): Promise<string> {
    return this.chain().then((c) => c.payoutNow(market, tokens));
  }
  fetchPaidCovers(owner: PublicKey | string): Promise<PaidCover[]> {
    return this.chain().then((c) => c.fetchPaidCovers(owner));
  }
  sellCover(market: TouchMarketView, tokens: number, maxSlippageBps: number): Promise<string> {
    return this.chain().then((c) => c.sellCover(market, tokens, maxSlippageBps));
  }
  claim(market: TouchMarketView): Promise<string> {
    return this.chain().then((c) => c.claim(market));
  }
  vaultDeposit(usdc: number): Promise<string> {
    return this.chain().then((c) => c.vaultDeposit(usdc));
  }
  vaultWithdraw(shares: number): Promise<string> {
    return this.chain().then((c) => c.vaultWithdraw(shares));
  }
  getSpotPrices(): Promise<SpotPrices> {
    return this.chain().then((c) => c.getSpotPrices());
  }
  getUsdcBalance(owner: PublicKey | string): Promise<number> {
    return this.chain().then((c) => c.getUsdcBalance(owner));
  }
  getCoversOutstanding(): Promise<number> {
    return this.chain().then((c) => c.getCoversOutstanding());
  }
}
