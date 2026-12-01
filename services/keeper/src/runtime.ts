import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { BackstopClient, KeypairWallet } from "@backstop/sdk";
import { adaptClient } from "./adapter.js";
import { loadConfig } from "./config.js";
import { BenchmarksHistory, HermesPrices } from "./hermes.js";
import { FallbackPrices, PushPrices } from "./push.js";
import { postAndRecordTouchNode } from "./post.js";
import { consoleLogger } from "./log.js";
import type { KeeperDeps } from "./types.js";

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
  const rpc = env.NEXT_PUBLIC_RPC_URL || "https://api.devnet.solana.com";
  const wallet = new KeypairWallet(loadKeypair(env.KEEPER_KEYPAIR));
  const programId = env.NEXT_PUBLIC_BACKSTOP_PROGRAM_ID ? new PublicKey(env.NEXT_PUBLIC_BACKSTOP_PROGRAM_ID) : undefined;
  const connection = new Connection(rpc, "confirmed");
  const sdk = new BackstopClient(connection, wallet, { cluster, programId });
  const hermes = new HermesPrices(env.HERMES_URL || "https://hermes.pyth.network", fetch, env.HERMES_API_KEY || undefined);
  // PRICE_FALLBACK=push: when Hermes fails, use the sponsored devnet push account (SOL only, no key).
  const prices =
    env.PRICE_FALLBACK === "push" && cluster === "devnet"
      ? new FallbackPrices(hermes, new PushPrices(connection), (asset, e) =>
          consoleLogger.warn(`Hermes failed for ${asset}, trying push feed`, { error: e instanceof Error ? e.message : String(e) }))
      : hermes;
  return {
    walletAddress: wallet.publicKey.toBase58(),
    client: adaptClient(sdk),
    prices,
    history: new BenchmarksHistory(
      env.PYTH_HISTORY_URL || "https://pyth.dourolabs.app/v1",
      fetch,
      env.HERMES_API_KEY || undefined,
      env.PYTH_HISTORY_CHANNEL || undefined,
    ),
    config,
    log: consoleLogger,
    postTouch: (touchMarket, updates) => postAndRecordTouchNode(sdk, touchMarket, updates),
    now: () => Math.floor(Date.now() / 1000),
    state: { scanned: new Map() },
  };
}
