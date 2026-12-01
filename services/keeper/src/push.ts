import { ComputeBudgetProgram, PublicKey, type Connection } from "@solana/web3.js";
import { type BackstopClient, type CreateTouchMarketParams } from "@backstop/sdk";
import { FEED_HEX } from "./hermes.js";
import type { Asset, PriceSource, PriceUpdate } from "./types.js";

/**
 * Fallback price path that needs no Hermes key: Pyth's sponsored push-feed accounts (shard 0) on
 * devnet are fully verified `PriceUpdateV2` accounts owned by the receiver, refreshed about every
 * 30 s. The program only checks owner, discriminator, verification level and feed id, so the
 * account can be passed straight to `create_touch_market` / `record_touch` with nothing to post.
 * Only SOL is kept fresh on devnet. A push update is marked in `PriceUpdate.base64` as `push:<account>`.
 */
export const PUSH_FEED_PROGRAM = new PublicKey("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
export const PUSH_PREFIX = "push:";
const MAX_AGE_S = 90; // the program accepts 120 s; leave room for confirmation

export function pushAccount(asset: Asset, shard = 0): PublicKey {
  const seed = Buffer.alloc(2);
  seed.writeUInt16LE(shard);
  return PublicKey.findProgramAddressSync([seed, Buffer.from(FEED_HEX[asset], "hex")], PUSH_FEED_PROGRAM)[0];
}

/** Decodes a Full-verified PriceUpdateV2 account. Layout: disc 8, write_authority 32, level 1 (Full), feed 32, price i64, conf u64, expo i32, publish_time i64. */
export function parsePushAccount(asset: Asset, data: Buffer): { price: number; publishTime: number } {
  if (data.length < 101 || data[40] !== 1) throw new Error(`push account for ${asset} is not Full verified`);
  if (data.subarray(41, 73).toString("hex") !== FEED_HEX[asset]) throw new Error(`push account feed id mismatch for ${asset}`);
  const price = Number(data.readBigInt64LE(73));
  const expo = data.readInt32LE(89);
  return { price: price * 10 ** expo, publishTime: Number(data.readBigInt64LE(93)) };
}

export class PushPrices implements PriceSource {
  constructor(
    private readonly connection: Connection,
    private readonly now: () => number = () => Math.floor(Date.now() / 1000),
  ) {}

  async latest(asset: Asset): Promise<PriceUpdate> {
    if (asset !== "SOL") throw new Error(`no fresh sponsored push feed on devnet for ${asset}`);
    const account = pushAccount(asset);
    const info = await this.connection.getAccountInfo(account, "confirmed");
    if (!info) throw new Error(`push account ${account.toBase58()} not found`);
    const { price, publishTime } = parsePushAccount(asset, info.data);
    const age = this.now() - publishTime;
    if (age > MAX_AGE_S) throw new Error(`push ${asset} price is ${age}s old`);
    return { base64: `${PUSH_PREFIX}${account.toBase58()}`, price, publishTime };
  }

  /** A push account only holds the newest price, so history lookups are not possible. */
  async at(): Promise<PriceUpdate | null> {
    return null;
  }
}

/** Tries `primary` (Hermes) first and falls back to `fallback` when it throws. */
export class FallbackPrices implements PriceSource {
  constructor(
    private readonly primary: PriceSource,
    private readonly fallback: PriceSource,
    private readonly onFallback: (asset: Asset, err: unknown) => void = () => {},
  ) {}

  async latest(asset: Asset): Promise<PriceUpdate> {
    try {
      return await this.primary.latest(asset);
    } catch (e) {
      this.onFallback(asset, e);
      return this.fallback.latest(asset);
    }
  }

  async at(asset: Asset, ts: number): Promise<PriceUpdate | null> {
    try {
      return await this.primary.at(asset, ts);
    } catch (e) {
      this.onFallback(asset, e);
      return this.fallback.at(asset, ts);
    }
  }
}

export const isPush = (base64: string) => base64.startsWith(PUSH_PREFIX);
const accountOf = (base64: string) => new PublicKey(base64.slice(PUSH_PREFIX.length));

export async function recordTouchPush(client: BackstopClient, touchMarket: PublicKey, update: string): Promise<string[]> {
  const ix = await client.recordTouchInstruction(touchMarket, accountOf(update));
  return [await client.sendTx([ix])];
}

export async function createTouchMarketPush(
  client: BackstopClient,
  params: Omit<CreateTouchMarketParams, "priceUpdate">,
  update: string,
): Promise<{ touchMarket: PublicKey; pmMarket: PublicKey; signatures: string[] }> {
  const r = await client.createTouchMarketInstruction({ ...params, priceUpdate: accountOf(update) });
  const sig = await client.sendTx([ComputeBudgetProgram.setComputeUnitLimit({ units: 600_000 }), r.instruction]);
  return { touchMarket: r.touchMarket, pmMarket: r.pmMarket, signatures: [sig] };
}
