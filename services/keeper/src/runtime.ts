import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { BackstopClient, KeypairWallet, postAndRecordTouch } from "@backstop/sdk";
import { adaptClient } from "./adapter.js";
import { loadConfig } from "./config.js";
import { BenchmarksHistory, HermesPrices } from "./hermes.js";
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
  const sdk = new BackstopClient(new Connection(rpc, "confirmed"), wallet, { cluster, programId });
  return {
    client: adaptClient(sdk),
    prices: new HermesPrices(env.HERMES_URL || "https://hermes.pyth.network"),
    history: new BenchmarksHistory(env.BENCHMARKS_URL || "https://benchmarks.pyth.network"),
    config,
    log: consoleLogger,
    postTouch: (touchMarket, updates) => postAndRecordTouch(sdk, touchMarket, updates),
    now: () => Math.floor(Date.now() / 1000),
    state: { scanned: new Map() },
  };
}
