import { PublicKey } from "@solana/web3.js";
import { FEED_HEX, SourceUnavailable, isUnavailable } from "./hermes.js";
import type { Asset, Logger, PriceSource, PriceUpdate } from "./types.js";

/** Pyth push oracle: owns the sponsored `PriceUpdateV2` feed accounts (same id on every cluster). */
export const PYTH_PUSH_ORACLE = new PublicKey("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
const PYTH_RECEIVER = "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ";

/** Address of the sponsored price feed account for `asset` on shard 0. */
export function feedAccount(asset: Asset, shard = 0): PublicKey {
  const s = Buffer.alloc(2);
  s.writeUInt16LE(shard);
  return PublicKey.findProgramAddressSync([s, Buffer.from(FEED_HEX[asset], "hex")], PYTH_PUSH_ORACLE)[0];
}

export interface DecodedPriceUpdate {
  verified: boolean;
  feedHex: string;
  price: number;
  conf: number;
  publishTime: number;
}

/**
 * Decodes a `PriceUpdateV2` account: 8-byte discriminator, 32-byte write authority, verification
 * level (0 = Partial + 1 byte of signatures, 1 = Full), then the `PriceFeedMessage`.
 */
export function decodePriceUpdateV2(data: Uint8Array): DecodedPriceUpdate {
  const d = Buffer.from(data);
  const level = d[40];
  let o = 41 + (level === 0 ? 1 : 0);
  const feedHex = d.subarray(o, o + 32).toString("hex");
  o += 32;
  const price = d.readBigInt64LE(o);
  const conf = d.readBigUInt64LE(o + 8);
  const expo = d.readInt32LE(o + 16);
  const publishTime = Number(d.readBigInt64LE(o + 20));
  return { verified: level === 1, feedHex, price: Number(price) * 10 ** expo, conf: Number(conf) * 10 ** expo, publishTime };
}

type GetAccount = (key: PublicKey) => Promise<{ owner: PublicKey; data: Uint8Array } | null>;

/**
 * Fallback price source with no API key: the Pyth sponsored feed accounts that the push oracle
 * keeps updated on chain. They are already posted and fully verified, so the program can read
 * them directly as `price_update` (`update.account`), and nothing is posted. On devnet only SOL/USD
 * is kept fresh (about every 30 s, checked Dec 1 2026); BTC and ETH were days old, so this
 * source reports them as unavailable rather than serving a stale price.
 */
export class OnChainPrices implements PriceSource {
  constructor(
    private readonly getAccount: GetAccount,
    private readonly now: () => number,
    /** The program rejects a create price older than 120 s; keep a margin for send time. */
    private readonly maxAgeSecs = 75,
  ) {}

  async latest(asset: Asset): Promise<PriceUpdate> {
    const key = feedAccount(asset);
    const info = await this.getAccount(key);
    if (!info) throw new SourceUnavailable(`no sponsored ${asset} feed account on this cluster`);
    if (info.owner.toBase58() !== PYTH_RECEIVER) throw new SourceUnavailable(`${asset} feed account has an unexpected owner`);
    const u = decodePriceUpdateV2(info.data);
    if (!u.verified || u.feedHex !== FEED_HEX[asset]) throw new SourceUnavailable(`${asset} feed account is not a fully verified ${asset} feed`);
    const age = this.now() - u.publishTime;
    if (age > this.maxAgeSecs) throw new SourceUnavailable(`on-chain ${asset} price is ${age}s old`);
    return { base64: "", account: key.toBase58(), price: u.price, publishTime: u.publishTime, source: "pyth-onchain" };
  }

  /** Past updates are not kept on chain. */
  async at(): Promise<PriceUpdate | null> {
    return null;
  }
}

export interface PriceSourceStatus {
  /** Source that served the last price per asset, or null when none could. */
  servedBy: Partial<Record<Asset, string | null>>;
  lastError: Partial<Record<Asset, string>>;
}

/**
 * Tries each source in order for every request. A source failing for any reason falls through
 * to the next; the source that served is logged when it changes and kept in `status`.
 */
export class FailoverPrices implements PriceSource {
  readonly status: PriceSourceStatus = { servedBy: {}, lastError: {} };

  constructor(
    private readonly sources: { name: string; source: PriceSource }[],
    private readonly log: Logger,
  ) {}

  private served(asset: Asset, name: string | null) {
    if (this.status.servedBy[asset] !== name) {
      if (name) this.log.info("price source", { asset, source: name, errors: this.status.lastError[asset] });
      else this.log.warn("no price source can serve", { asset, errors: this.status.lastError[asset] });
    }
    this.status.servedBy[asset] = name;
  }

  async latest(asset: Asset): Promise<PriceUpdate> {
    const errors: string[] = [];
    let allUnavailable = true;
    for (const { name, source } of this.sources) {
      try {
        const u = await source.latest(asset);
        this.served(asset, name);
        return { ...u, source: name };
      } catch (e) {
        if (!isUnavailable(e)) allUnavailable = false;
        errors.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    this.status.lastError[asset] = errors.join("; ");
    this.served(asset, null);
    const msg = `no price for ${asset} (${errors.join("; ")})`;
    throw allUnavailable ? new SourceUnavailable(msg) : new Error(msg);
  }

  async at(asset: Asset, ts: number): Promise<PriceUpdate | null> {
    let firstErr: unknown;
    for (const { name, source } of this.sources) {
      try {
        const u = await source.at(asset, ts);
        if (u) return { ...u, source: name };
      } catch (e) {
        firstErr ??= e;
      }
    }
    if (firstErr && !isUnavailable(firstErr)) throw firstErr;
    return null;
  }
}
