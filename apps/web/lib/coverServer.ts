// Server-only loader for the cover link routes: markets, spot and a read-only SDK client.
import { Connection, PublicKey } from "@solana/web3.js";
import { BackstopClient, readOnlyWallet } from "@backstop/sdk";
import type { TouchMarketView } from "@backstop/core";
import { CLUSTER } from "./config";
import { PYTH_FEEDS } from "./pythFeeds";
import { parseDailySlug, resolveDaily } from "./coverAction";
import { devnetRpcUrls } from "./priceFallback";

const DEFAULT_RPC = { devnet: "https://api.devnet.solana.com", "mainnet-beta": "https://api.mainnet-beta.solana.com" };

export function serverConnection(): Connection {
  // FN01: PROOF_RPC_URL may be a comma list (HW02); the raw value is not a URL, which made every cover link answer 502.
  if (CLUSTER === "devnet") return new Connection(devnetRpcUrls()[0]!, "confirmed");
  return new Connection(process.env.PROOF_RPC_URL?.split(",")[0]?.trim() || process.env.NEXT_PUBLIC_RPC_URL || DEFAULT_RPC[CLUSTER], "confirmed");
}

export function clientFor(conn: Connection, owner: PublicKey) {
  return new BackstopClient(conn, readOnlyWallet(owner) as never, { cluster: CLUSTER });
}

/** Spot for picking a line: Pyth Hermes, then Coinbase if Hermes refuses (only used to choose a market, never to price). */
export async function spotPrice(asset: keyof typeof PYTH_FEEDS): Promise<number> {
  try {
    return await hermesSpot(asset);
  } catch {
    const res = await fetch(`https://api.coinbase.com/v2/prices/${asset}-USD/spot`, { cache: "no-store" });
    if (!res.ok) throw new Error(`price feed ${res.status}`);
    const n = Number(((await res.json()) as { data: { amount: string } }).data.amount);
    if (!(n > 0)) throw new Error("price feed empty");
    return n;
  }
}

async function hermesSpot(asset: keyof typeof PYTH_FEEDS): Promise<number> {
  const base = process.env.HERMES_URL || "https://hermes.pyth.network";
  const key = process.env.HERMES_API_KEY;
  const res = await fetch(`${base}/v2/updates/price/latest?ids[]=${PYTH_FEEDS[asset]}&parsed=true&encoding=hex`, {
    headers: key ? { Authorization: `Bearer ${key}` } : {},
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`price feed ${res.status}`);
  const body = (await res.json()) as { parsed: { price: { price: string; expo: number } }[] };
  const p = body.parsed[0]?.price;
  if (!p) throw new Error("price feed empty");
  return Number(p.price) * 10 ** p.expo;
}

/** `key` is a TouchMarket address or a stable daily slug. Null when nothing matches. */
export async function resolveMarket(key: string, client: BackstopClient): Promise<TouchMarketView | null> {
  const markets = await client.fetchTouchMarkets();
  const daily = parseDailySlug(key);
  const now = Math.floor(Date.now() / 1000);
  if (daily) return resolveDaily(daily, markets, await spotPrice(daily.asset), now);
  const m = markets.find((x) => x.address === key) ?? null;
  return m && !m.resolved && !m.touched && m.endTs > now ? m : null;
}
