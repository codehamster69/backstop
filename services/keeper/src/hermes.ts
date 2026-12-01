import type { Asset, Candle, HistorySource, PriceSource, PriceUpdate } from "./types.js";

/**
 * A price or history source that cannot serve right now and should not count as a failed job:
 * a refused key (401/403), or an on-chain feed that is stale. Callers fall through to the next
 * source, and jobs skip the asset with a warning instead of failing the tick.
 */
export class SourceUnavailable extends Error {
  readonly unavailable = true;
}
export const isUnavailable = (e: unknown): e is SourceUnavailable => !!e && typeof e === "object" && (e as { unavailable?: boolean }).unavailable === true;

// Feed ids (SPEC section 2). The keeper needs them as plain hex; the SDK keeps the same table.
export const FEED_HEX: Record<Asset, string> = {
  SOL: "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d",
  BTC: "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43",
  ETH: "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace",
};

type Fetch = typeof fetch;

async function getJson(f: Fetch, url: string, apiKey?: string): Promise<any> {
  let last: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await f(url, { headers: { accept: "application/json", ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) } });
      if (r.status === 404) return null;
      // A refused key will not start working on retry.
      if (r.status === 401 || r.status === 403) throw new SourceUnavailable(`${url.split("?")[0]} refused the key (${r.status})`);
      if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
      return await r.json();
    } catch (e) {
      if (isUnavailable(e)) throw e;
      last = e;
      await new Promise((res) => setTimeout(res, 300 * (attempt + 1)));
    }
  }
  throw new Error(`GET ${url.split("?")[0]} failed: ${last instanceof Error ? last.message : last}`);
}

function parseUpdate(asset: Asset, json: any): PriceUpdate | null {
  const parsed = json?.parsed?.[0];
  const data: string[] | undefined = json?.binary?.data;
  if (!parsed || !data?.length) return null;
  const price = Number(parsed.price.price) * 10 ** Number(parsed.price.expo);
  return { base64: data[0]!, price, publishTime: Number(parsed.price.publish_time), source: "hermes" };
}

export class HermesPrices implements PriceSource {
  constructor(
    private readonly baseUrl: string,
    private readonly fetchFn: Fetch = fetch,
    private readonly apiKey?: string,
  ) {}

  private url(path: string, asset: Asset) {
    return `${this.baseUrl.replace(/\/$/, "")}${path}?ids[]=0x${FEED_HEX[asset]}&encoding=base64&parsed=true`;
  }

  async latest(asset: Asset): Promise<PriceUpdate> {
    const u = parseUpdate(asset, await getJson(this.fetchFn, this.url("/v2/updates/price/latest", asset), this.apiKey));
    if (!u) throw new Error(`Hermes returned no ${asset} price`);
    return u;
  }

  async at(asset: Asset, ts: number): Promise<PriceUpdate | null> {
    return parseUpdate(asset, await getJson(this.fetchFn, this.url(`/v2/updates/price/${Math.floor(ts)}`, asset), this.apiKey));
  }
}

/**
 * Pyth Pro History API (replaces the retired benchmarks.pyth.network TradingView shim).
 * `GET {base}/{channel}/history?symbol=Crypto.SOL/USD&resolution=1|60&from=&to=`, bearer auth.
 */
export class BenchmarksHistory implements HistorySource {
  constructor(
    private readonly baseUrl: string,
    private readonly fetchFn: Fetch = fetch,
    private readonly apiKey?: string,
    private readonly channel = "fixed_rate@200ms",
  ) {}

  async candles(asset: Asset, resolutionMinutes: 1 | 60, from: number, to: number): Promise<Candle[]> {
    const url =
      `${this.baseUrl.replace(/\/$/, "")}/${encodeURIComponent(this.channel)}/history` +
      `?symbol=${encodeURIComponent(`Crypto.${asset}/USD`)}&resolution=${resolutionMinutes}` +
      `&from=${Math.floor(from)}&to=${Math.floor(to)}`;
    const j = await getJson(this.fetchFn, url, this.apiKey);
    if (!j || j.s !== "ok" || !Array.isArray(j.t)) return [];
    return j.t.map((t: number, i: number) => ({ t, low: j.l[i], high: j.h[i], close: j.c[i] }));
  }
}
