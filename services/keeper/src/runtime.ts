import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { BackstopClient, KeypairWallet } from "@backstop/sdk";
import { adaptClient } from "./adapter.js";
import { loadConfig } from "./config.js";
import { BenchmarksHistory, HermesPrices } from "./hermes.js";
import { postAndRecordTouchNode } from "./post.js";
import { feedFromEnv } from "./feed.js";
import { alertsFromEnv } from "./alerts/service.js";
import { consoleLogger } from "./log.js";
import { FailoverPrices, OnChainPrices } from "./prices.js";
import { rpcFailover, rpcLabel, rpcUrlsFromEnv } from "./rpc.js";
import type { KeeperDeps, PriceSource } from "./types.js";

export function loadKeypair(raw: string | undefined): Keypair {
  if (!raw) throw new Error("KEEPER_KEYPAIR is not set (expected a JSON array of 64 bytes)");
  let bytes: number[];
  try {
    bytes = JSON.parse(raw);
  } catch {
    throw new Error("KEEPER_KEYPAIR is not valid JSON (expected a JSON array of 64 bytes)");
  }
  return Keypair.fromSecretKey(Uint8Array.from(bytes));
}

/** Builds the keeper's dependencies from environment variables (names in `.env.example`). */
export function buildDeps(env: Record<string, string | undefined> = process.env): KeeperDeps {
  const config = loadConfig(env);
  const cluster = env.NEXT_PUBLIC_CLUSTER === "mainnet-beta" ? "mainnet-beta" : "devnet";
  if (cluster === "mainnet-beta" && env.ALLOW_MAINNET !== "true") {
    throw new Error("refusing to run on mainnet-beta: devnet only unless a work package says otherwise (set ALLOW_MAINNET=true)");
  }
  const log = consoleLogger;
  const now = () => Math.floor(Date.now() / 1000);
  // HW02: ordered RPC list with failover on 429 / 5xx / timeout (see rpc.ts).
  const urls = rpcUrlsFromEnv(env);
  const rpc = rpcFailover(urls, {
    timeoutMs: Number(env.RPC_TIMEOUT_MS || 15_000),
    primaryRetrySecs: Number(env.RPC_PRIMARY_RETRY_SECS || 300),
    onSwitch: (s) => log.warn("rpc failover", s),
  });
  log.info("rpc endpoints", { order: urls.map(rpcLabel) });
  const wallet = new KeypairWallet(loadKeypair(env.KEEPER_KEYPAIR));
  const programId = env.NEXT_PUBLIC_BACKSTOP_PROGRAM_ID ? new PublicKey(env.NEXT_PUBLIC_BACKSTOP_PROGRAM_ID) : undefined;
  const connection = new Connection(urls[0]!, { commitment: "confirmed", fetch: rpc.fetch, wsEndpoint: env.RPC_WS_URL || undefined });
  const sdk = new BackstopClient(connection, wallet, { cluster, programId });
  // HW02: keyed Hermes first (when a key is set), then the Pyth sponsored feed accounts on chain.
  const priceSources: { name: string; source: PriceSource }[] = [];
  if (env.HERMES_API_KEY) {
    priceSources.push({ name: "hermes", source: new HermesPrices(env.HERMES_URL || "https://hermes.pyth.network", fetch, env.HERMES_API_KEY) });
  }
  priceSources.push({
    name: "pyth-onchain",
    source: new OnChainPrices(async (k) => {
      const info = await connection.getAccountInfo(k, "confirmed");
      return info && { owner: info.owner, data: info.data };
    }, now),
  });
  const prices = new FailoverPrices(priceSources, log);
  return {
    walletAddress: wallet.publicKey.toBase58(),
    client: adaptClient(sdk),
    prices,
    sources: { rpc: rpc.state, prices: prices.status },
    history: new BenchmarksHistory(
      env.PYTH_HISTORY_URL || "https://pyth.dourolabs.app/v1",
      fetch,
      env.HERMES_API_KEY || undefined,
      env.PYTH_HISTORY_CHANNEL || undefined,
    ),
    config,
    log,
    feed: feedFromEnv(env, log),
    alerts: alertsFromEnv(env, log),
    postTouch: (touchMarket, updates, account) => postAndRecordTouchNode(sdk, touchMarket, updates, account),
    now,
    state: { scanned: new Map() },
  };
}
