import { AnchorProvider, BN, Program, type Idl } from "@anchor-lang/core";
import { PmAmmClient } from "@pm-amm/sdk";
import bs58 from "bs58";
import { i80f48ToNumber } from "@pm-amm/sdk/math";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  AccountLayout,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  Connection,
  PublicKey,
  Transaction,
  type Signer,
  type TransactionInstruction,
} from "@solana/web3.js";
import { marketName, type CoverQuote, type TouchMarketView } from "@backstop/core";
import {
  type ConfigAccount,
  type TouchMarketAccount,
  accountDiscriminator,
  camelize,
  decodeConfig,
  decodeTouchMarket,
} from "./accounts";
import {
  BACKSTOP_IDL,
  BACKSTOP_PROGRAM_ID,
  DIRECTION_DOWN,
  DIRECTION_UP,
  E8,
  PM_AMM_PROGRAM_ID,
  USDC_UNIT,
  assetForFeed,
  feedIdFor,
} from "./constants";
import { poolAt, poolDepth, poolPrice, usdcForSellingYes, usdcForYes, type Pool } from "./curve";
import { authorityUsdcAta, configPda, marketAuthorityPda, touchMarketPda } from "./pda";
import type { AnchorWallet, ClientOptions, CoverPosition, CreateTouchMarketParams, VaultView } from "./types";

const CU_LIMIT = (units: number) => ComputeBudgetProgram.setComputeUnitLimit({ units });
const CU_MARKET_CREATE = 600_000;
const CU_PM_AMM = 1_400_000; // pm-AMM swap / claim need well over the 200k default
const CU_RESOLVE = 400_000;
const MAX_MARKET_ID_TRIES = 8;

export class BackstopClient {
  readonly connection: Connection;
  readonly wallet: AnchorWallet;
  readonly cluster: ClientOptions["cluster"];
  readonly programId: PublicKey;
  readonly program: Program<Idl>;
  private readonly now: () => number;
  private readonly commitment: NonNullable<ClientOptions["commitment"]>;
  private pmClient?: PmAmmClient;
  private configCache?: ConfigAccount;

  constructor(connection: Connection, wallet: AnchorWallet, opts: ClientOptions) {
    this.connection = connection;
    this.wallet = wallet;
    this.cluster = opts.cluster;
    this.programId = opts.programId ?? BACKSTOP_PROGRAM_ID;
    this.now = opts.now ?? (() => Math.floor(Date.now() / 1000));
    this.commitment = opts.commitment ?? "confirmed";
    const provider = new AnchorProvider(connection, wallet as never, { commitment: this.commitment });
    this.program = new Program({ ...(BACKSTOP_IDL as object), address: this.programId.toBase58() } as Idl, provider);
  }

  // The IDL is loaded untyped, so the dynamic builders have no static keys.
  private get methods(): any {
    return this.program.methods as never;
  }

  // ---- PDAs ----------------------------------------------------------------
  get configAddress() {
    return configPda(this.programId);
  }
  get marketAuthority() {
    return marketAuthorityPda(this.programId);
  }
  touchMarketAddress(pmMarket: PublicKey) {
    return touchMarketPda(pmMarket, this.programId);
  }

  // ---- reads ---------------------------------------------------------------
  async fetchConfig(): Promise<ConfigAccount> {
    const info = await this.connection.getAccountInfo(this.configAddress, this.commitment);
    if (!info) throw new Error("Backstop is not initialized: Config account not found");
    return (this.configCache = decodeConfig(info.data));
  }

  /** All Backstop markets joined with their pm-AMM pool. */
  async fetchTouchMarkets(filter?: { activeOnly?: boolean }): Promise<TouchMarketView[]> {
    const rows = await this.connection.getProgramAccounts(this.programId, {
      commitment: this.commitment,
      filters: [{ memcmp: { offset: 0, bytes: bs58Encode(accountDiscriminator("TouchMarket")) } }],
    });
    const touches = rows.map((r) => ({ address: r.pubkey, account: decodeTouchMarket(r.account.data) }));
    if (touches.length === 0) return [];
    const pm = await this.pm();
    const pmInfos = await this.connection.getMultipleAccountsInfo(
      touches.map((t) => t.account.pmMarket),
      this.commitment,
    );
    const now = this.now();
    const views: TouchMarketView[] = [];
    touches.forEach((t, i) => {
      const info = pmInfos[i];
      if (!info) return;
      const asset = assetForFeed(t.account.feedId);
      if (!asset) return; // not one of ours to display
      const pmMarket = camelize(pm.program.coder.accounts.decode("market", info.data));
      views.push(this.toView(t.address, t.account, pmMarket, now, asset));
    });
    const out = filter?.activeOnly ? views.filter((v) => !v.resolved && !v.touched && v.endTs > now) : views;
    return out.sort((a, b) => a.endTs - b.endTs || a.barrier - b.barrier);
  }

  async fetchTouchMarket(touchMarket: PublicKey): Promise<TouchMarketAccount> {
    const info = await this.connection.getAccountInfo(touchMarket, this.commitment);
    if (!info) throw new Error(`TouchMarket ${touchMarket.toBase58()} not found`);
    return decodeTouchMarket(info.data);
  }

  /** Raw-unit pool state for a market, or null if it has none (no liquidity, ended or resolved). */
  async fetchPool(market: TouchMarketView): Promise<Pool | null> {
    const pm = await this.pm();
    const m = await pm.fetchMarket(new PublicKey(market.pmMarket));
    return m ? poolAt(m as never, this.now()) : null;
  }

  /** Vault module: lands with WP04 (second PR of WP05). */
  async fetchVault(): Promise<VaultView> {
    throw new Error("vault module is not available yet (WP05 part 2, after WP04)");
  }

  // ---- trader --------------------------------------------------------------
  /** Cheapest purchase of `tokens` YES tokens (= USDC paid on a touch), 2% fee included. */
  async quoteCover(market: TouchMarketView, tokens: number): Promise<CoverQuote> {
    if (!(tokens > 0)) throw new RangeError("tokens must be positive");
    const pool = await this.fetchPool(market);
    if (!pool) throw new Error("market has no liquidity or is no longer tradable");
    const q = usdcForYes(pool, Math.round(tokens * USDC_UNIT));
    if (!q) throw new Error("not enough liquidity in the market for that many tokens");
    const premiumUsd = q.amountIn / USDC_UNIT;
    return { market, tokens, premiumUsd, avgPrice: premiumUsd / tokens, priceImpact: q.priceImpact };
  }

  /** Estimated USDC proceeds (after the 2% fee) for selling `tokens` YES tokens now. */
  async quoteSell(market: TouchMarketView, tokens: number): Promise<number> {
    const pool = await this.fetchPool(market);
    if (!pool) return 0;
    return usdcForSellingYes(pool, Math.round(tokens * USDC_UNIT)) / USDC_UNIT;
  }

  async buyCover(quote: CoverQuote, maxSlippageBps: number): Promise<string> {
    const pm = await this.pm();
    const owner = this.wallet.publicKey;
    const market = new PublicKey(quote.market.pmMarket);
    const amountIn = Math.round(quote.premiumUsd * USDC_UNIT);
    const minOutput = Math.floor((quote.tokens * USDC_UNIT * (10_000 - maxSlippageBps)) / 10_000);
    const swap = await pm.ix.swap({
      signer: owner,
      market,
      direction: "usdcToYes",
      amountIn,
      minOutput,
      creatorAuthority: this.marketAuthority,
    });
    return this.sendTx([CU_LIMIT(CU_PM_AMM), ...this.outcomeAtas(pm, market, owner), swap]);
  }

  async sellCover(market: TouchMarketView, tokens: number, maxSlippageBps: number): Promise<string> {
    const pm = await this.pm();
    const owner = this.wallet.publicKey;
    const pmMarket = new PublicKey(market.pmMarket);
    const expected = await this.quoteSell(market, tokens);
    const swap = await pm.ix.swap({
      signer: owner,
      market: pmMarket,
      direction: "yesToUsdc",
      amountIn: Math.round(tokens * USDC_UNIT),
      minOutput: Math.floor((expected * USDC_UNIT * (10_000 - maxSlippageBps)) / 10_000),
      creatorAuthority: this.marketAuthority,
    });
    return this.sendTx([CU_LIMIT(CU_PM_AMM), ...this.outcomeAtas(pm, pmMarket, owner), swap]);
  }

  /** pm-AMM `claim_winnings` on a resolved market. */
  async claim(market: TouchMarketView): Promise<string> {
    const pm = await this.pm();
    const owner = this.wallet.publicKey;
    const pmMarket = new PublicKey(market.pmMarket);
    const ix = await pm.ix.claimWinnings({ signer: owner, market: pmMarket });
    return this.sendTx([CU_LIMIT(CU_PM_AMM), ...this.outcomeAtas(pm, pmMarket, owner), ix]);
  }

  /** YES tokens held by `owner` in every Backstop market, valued at the pool price (or 0 / 1 once resolved). */
  async fetchCovers(owner: PublicKey): Promise<CoverPosition[]> {
    const markets = await this.fetchTouchMarkets();
    if (markets.length === 0) return [];
    const pm = await this.pm();
    const atas = markets.map((m) => getAssociatedTokenAddressSync(pm.yesMint(new PublicKey(m.pmMarket)), owner, true));
    const infos = await this.connection.getMultipleAccountsInfo(atas, this.commitment);
    const covers: CoverPosition[] = [];
    markets.forEach((market, i) => {
      const info = infos[i];
      if (!info) return;
      const tokens = Number(AccountLayout.decode(info.data).amount) / USDC_UNIT;
      if (tokens <= 0) return;
      covers.push({ market, tokens, valueUsd: tokens * market.yesPrice });
    });
    return covers;
  }

  // ---- underwriter (WP04) ----------------------------------------------------
  async vaultDeposit(_usdc: number): Promise<string> {
    throw new Error("vault module is not available yet (WP05 part 2, after WP04)");
  }
  async vaultWithdraw(_shares: number): Promise<string> {
    throw new Error("vault module is not available yet (WP05 part 2, after WP04)");
  }

  // ---- keeper --------------------------------------------------------------
  /**
   * Creates the pm-AMM market and its TouchMarket. pm-AMM market ids are shared by every pm-AMM
   * user and Backstop requires `market_id >= config.next_market_nonce`, so a random id would
   * break the next create. Instead this picks `max(nextMarketNonce, wall-clock milliseconds)` and
   * skips ids whose pm-AMM market already exists. Pass `marketId` to choose one yourself.
   */
  async createTouchMarket(p: CreateTouchMarketParams): Promise<{ touchMarket: PublicKey; pmMarket: PublicKey }> {
    const pm = await this.pm();
    const config = await this.fetchConfig();
    const barrierE8 = BigInt(Math.round(p.barrier * E8));
    const name = marketName(p.asset, p.direction, p.barrier, p.endTs);

    let id = p.marketId ?? maxBig(config.nextMarketNonce, BigInt(Date.now()));
    if (p.marketId === undefined) {
      for (let tries = 0; tries < MAX_MARKET_ID_TRIES; tries++) {
        if (!(await this.connection.getAccountInfo(pm.marketPda(id), this.commitment))) break;
        id += 1n;
      }
    }
    const pmMarket = pm.marketPda(id);
    const ix = await this.methods
      .createTouchMarket(
        new BN(id.toString()),
        Array.from(feedIdFor(p.asset)),
        p.direction === "down" ? DIRECTION_DOWN : DIRECTION_UP,
        new BN(barrierE8.toString()),
        new BN(p.endTs),
        p.initialPriceBps,
        name,
      )
      .accountsPartial({
        keeper: this.wallet.publicKey,
        config: this.configAddress,
        marketAuthority: this.marketAuthority,
        pmMarket,
        collateralMint: config.collateralMint,
        yesMint: pm.yesMint(pmMarket),
        noMint: pm.noMint(pmMarket),
        pmVault: pm.marketVault(pmMarket),
        yesMetadata: pm.metadataPda(pm.yesMint(pmMarket)),
        noMetadata: pm.metadataPda(pm.noMint(pmMarket)),
      })
      .instruction();
    await this.sendTx([CU_LIMIT(CU_MARKET_CREATE), ix]);
    return { touchMarket: this.touchMarketAddress(pmMarket), pmMarket };
  }

  /** `record_touch` with an already posted `PriceUpdateV2` account. See `postAndRecordTouch` for the one-shot path. */
  async recordTouch(touchMarket: PublicKey, priceUpdateAccount: PublicKey): Promise<string> {
    return this.sendTx([await this.recordTouchInstruction(touchMarket, priceUpdateAccount)]);
  }

  async recordTouchInstruction(touchMarket: PublicKey, priceUpdateAccount: PublicKey): Promise<TransactionInstruction> {
    return this.methods
      .recordTouch()
      .accountsPartial({ touchMarket, priceUpdate: priceUpdateAccount })
      .instruction();
  }

  async resolve(touchMarket: PublicKey): Promise<string> {
    const t = await this.fetchTouchMarket(touchMarket);
    const ix = await this.methods
      .resolve()
      .accountsPartial({
        config: this.configAddress,
        touchMarket,
        marketAuthority: this.marketAuthority,
        pmMarket: t.pmMarket,
      })
      .instruction();
    return this.sendTx([CU_LIMIT(CU_RESOLVE), ix]);
  }

  async sweepFees(): Promise<string> {
    const config = await this.fetchConfig();
    const ix = await this.methods
      .sweepFees()
      .accountsPartial({
        config: this.configAddress,
        marketAuthority: this.marketAuthority,
        authorityUsdc: authorityUsdcAta(config.collateralMint, this.programId),
        feeDestination: config.feeDestination,
      })
      .instruction();
    return this.sendTx([ix]);
  }

  async startEpoch(): Promise<string> {
    throw new Error("vault module is not available yet (WP05 part 2, after WP04)");
  }
  async allocate(_pmMarket: PublicKey, _usdc: number): Promise<string> {
    throw new Error("vault module is not available yet (WP05 part 2, after WP04)");
  }
  async settle(_pmMarket: PublicKey): Promise<string> {
    throw new Error("vault module is not available yet (WP05 part 2, after WP04)");
  }
  async endEpoch(): Promise<string> {
    throw new Error("vault module is not available yet (WP05 part 2, after WP04)");
  }

  // ---- helpers -------------------------------------------------------------
  /** The pm-AMM SDK client bound to this cluster's collateral (read from `Config`). */
  async pm(): Promise<PmAmmClient> {
    if (!this.pmClient) {
      const config = this.configCache ?? (await this.fetchConfig());
      this.pmClient = PmAmmClient.readOnly(this.connection, PM_AMM_PROGRAM_ID, config.collateralMint, {
        commitment: this.commitment,
      });
    }
    return this.pmClient;
  }

  /** Signs with the wallet (plus any extra `signers`) and sends one legacy transaction. */
  async sendTx(ixs: TransactionInstruction[], signers: Signer[] = []): Promise<string> {
    const { blockhash, lastValidBlockHeight } = await this.connection.getLatestBlockhash(this.commitment);
    const tx = new Transaction({ feePayer: this.wallet.publicKey, blockhash, lastValidBlockHeight }).add(...ixs);
    if (signers.length) tx.partialSign(...signers);
    const signed = await this.wallet.signTransaction(tx);
    const signature = await this.connection.sendRawTransaction(signed.serialize());
    const res = await this.connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, this.commitment);
    if (res.value.err) throw new Error(`transaction ${signature} failed: ${JSON.stringify(res.value.err)}`);
    return signature;
  }

  private outcomeAtas(pm: PmAmmClient, market: PublicKey, owner: PublicKey): TransactionInstruction[] {
    return [pm.yesMint(market), pm.noMint(market)].map((mint) =>
      createAssociatedTokenAccountIdempotentInstruction(
        this.wallet.publicKey,
        getAssociatedTokenAddressSync(mint, owner, true),
        owner,
        mint,
        TOKEN_PROGRAM_ID,
        ASSOCIATED_TOKEN_PROGRAM_ID,
      ),
    );
  }

  private toView(
    address: PublicKey,
    t: TouchMarketAccount,
    pmMarket: Record<string, any>,
    now: number,
    asset: NonNullable<ReturnType<typeof assetForFeed>>,
  ): TouchMarketView {
    const pool = poolAt(pmMarket as never, now);
    let yesPrice: number;
    if (pmMarket.resolved) yesPrice = pmMarket.winningSide === 1 ? 1 : 0;
    else if (pool) yesPrice = poolPrice(pool);
    else yesPrice = t.touched ? 1 : i80f48ToNumber(pmMarket.lZero) > 0 ? 0 : pmMarket.initialPriceBps / 10_000;
    return {
      address: address.toBase58(),
      pmMarket: t.pmMarket.toBase58(),
      asset,
      direction: t.direction,
      barrier: Number(t.barrierE8) / E8,
      startTs: t.startTs,
      endTs: t.endTs,
      touched: t.touched,
      resolved: t.resolved,
      yesPrice,
      liquidityUsd: pool ? poolDepth(pool) / USDC_UNIT : 0,
    };
  }
}

const maxBig = (a: bigint, b: bigint) => (a > b ? a : b);

const bs58Encode = (b: Uint8Array) => bs58.encode(b);
