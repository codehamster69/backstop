// Server-only fallbacks for spot prices and chart history when Pyth Hermes / the history API refuse
// (HW02: Hermes needs a paid key since Aug 2026). Display only; markets always settle on Pyth.
import { Connection, PublicKey } from "@solana/web3.js";
import { PYTH_FEEDS } from "@/lib/pythFeeds";

type Asset = keyof typeof PYTH_FEEDS;
const PUSH_ORACLE = new PublicKey("pythWSnswVUd12oZpeFP8e9CVaEqJg25g1Vtc2biRsT");
/** Older than this, a sponsored on-chain price is not shown. */
const MAX_AGE_SECS = 120;

/** Ordered devnet RPC list: `PROOF_RPC_URL` (comma separated allowed), then the public devnet RPC. */
export function devnetRpcUrls(): string[] {
  const list = (process.env.PROOF_RPC_URL ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return [...list, "https://api.devnet.solana.com"].filter((u, i, a) => a.indexOf(u) === i);
}

/** Runs `fn` on each RPC in order until one succeeds. */
export async function withRpcFailover<T>(urls: string[], fn: (conn: Connection) => Promise<T>): Promise<T> {
  let last: unknown;
  for (const url of urls) {
    try {
      return await fn(new Connection(url, { commitment: "confirmed", disableRetryOnRateLimit: true }));
    } catch (e) {
      last = e;
    }
  }
  throw last instanceof Error ? last : new Error(String(last));
}

function feedAccount(asset: Asset): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.alloc(2), Buffer.from(PYTH_FEEDS[asset], "hex")], PUSH_ORACLE)[0];
}

/** Pyth sponsored feed accounts on devnet (the accounts the keeper settles with). Fresh ones only. */
async function onChain(assets: Asset[]): Promise<Partial<Record<Asset, number>>> {
  const infos = await withRpcFailover(devnetRpcUrls(), (c) => c.getMultipleAccountsInfo(assets.map(feedAccount)));
  const out: Partial<Record<Asset, number>> = {};
  const now = Date.now() / 1000;
  infos.forEach((info, i) => {
    if (!info || info.data.length < 133 || info.data[40] !== 1) return; // missing or not fully verified
    const d = Buffer.from(info.data);
    const o = 41 + 32;
    const price = Number(d.readBigInt64LE(o)) * 10 ** d.readInt32LE(o + 16);
    if (now - Number(d.readBigInt64LE(o + 20)) <= MAX_AGE_SECS) out[assets[i]!] = price;
  });
  return out;
}

const COINBASE = "https://api.exchange.coinbase.com/products";

async function coinbaseSpot(asset: Asset): Promise<number | undefined> {
  const r = await fetch(`${COINBASE}/${asset}-USD/ticker`, { next: { revalidate: 5 } });
  if (!r.ok) return undefined;
  const p = Number(((await r.json()) as { price?: string }).price);
  return Number.isFinite(p) && p > 0 ? p : undefined;
}

/** Spot for every asset: Pyth on chain where fresh (devnet SOL), Coinbase for the rest. */
export async function fallbackSpots(): Promise<{ prices: Partial<Record<Asset, number>>; sources: Partial<Record<Asset, string>> }> {
  const assets = Object.keys(PYTH_FEEDS) as Asset[];
  const prices = await onChain(assets).catch(() => ({}) as Partial<Record<Asset, number>>);
  const sources: Partial<Record<Asset, string>> = {};
  for (const a of assets) {
    if (prices[a] !== undefined) sources[a] = "pyth-onchain";
    else {
      const p = await coinbaseSpot(a).catch(() => undefined);
      if (p !== undefined) {
        prices[a] = p;
        sources[a] = "coinbase";
      }
    }
  }
  return { prices, sources };
}

/** Close prices for the chart from Coinbase candles (granularity in seconds: 60, 300, 900). */
export async function coinbaseCloses(asset: Asset, from: number, to: number, granularity: 60 | 300 | 900): Promise<[number, number][]> {
  const url = `${COINBASE}/${asset}-USD/candles?granularity=${granularity}&start=${new Date(from * 1000).toISOString()}&end=${new Date(to * 1000).toISOString()}`;
  const r = await fetch(url, { next: { revalidate: 20 } });
  if (!r.ok) throw new Error(`coinbase ${r.status}`);
  const rows = (await r.json()) as [number, number, number, number, number, number][];
  // [time, low, high, open, close, volume], newest first
  return rows.map((c) => [c[0], c[4]] as [number, number]).sort((a, b) => a[0] - b[0]);
}
