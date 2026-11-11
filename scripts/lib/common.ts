// Shared helpers for the devnet scripts. Devnet only: sending to a mainnet RPC is refused.
import { AnchorProvider } from "@anchor-lang/core";
import { KeypairWallet } from "@backstop/sdk";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import fs from "node:fs";

export const KEYS_DIR = process.env.KEYS_DIR ?? "/mnt/project-files/backstop/keys";
export const DEPLOY_DIR = process.env.DEPLOY_DIR ?? "/mnt/project-files/backstop/deploy";
export const RPC_URL = process.env.RPC_URL ?? "https://api.devnet.solana.com";
export const HERMES_URL = process.env.HERMES_URL ?? "https://hermes.pyth.network";
export const MUSDC_FAUCET_URL = process.env.MUSDC_FAUCET_URL ?? "https://pm-amm-devnet.vercel.app/api/faucet";
export const DEVNET_MUSDC = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");

// Optional secrets file kept outside git (never print its contents).
const hermesEnv = `${KEYS_DIR}/hermes.env`;
if (!process.env.HERMES_API_KEY && fs.existsSync(hermesEnv)) {
  const m = /^HERMES_API_KEY=(.+)$/m.exec(fs.readFileSync(hermesEnv, "utf8"));
  if (m) process.env.HERMES_API_KEY = m[1]!.trim();
}

if (/mainnet/i.test(RPC_URL)) throw new Error("refusing to run: RPC_URL looks like mainnet. These scripts are devnet only.");

export const connection = new Connection(RPC_URL, "confirmed");

export function loadKeypair(name: string): Keypair {
  const p = name.includes("/") ? name : `${KEYS_DIR}/${name}.json`;
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));
}

export const walletFor = (kp: Keypair) => new KeypairWallet(kp);
export const providerFor = (kp: Keypair) =>
  new AnchorProvider(connection, walletFor(kp) as never, { commitment: "confirmed" });

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const sol = (lamports: number) => (lamports / 1e9).toFixed(4);

export async function transferSol(from: Keypair, to: PublicKey, lamports: number): Promise<string> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  const tx = new Transaction({ feePayer: from.publicKey, blockhash, lastValidBlockHeight }).add(
    SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: to, lamports }),
  );
  tx.sign(from);
  const sig = await connection.sendRawTransaction(tx.serialize());
  await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight });
  return sig;
}

/** Tops `to` up to `minLamports` from `from`. */
export async function ensureSol(from: Keypair, to: PublicKey, minLamports: number): Promise<void> {
  const bal = await connection.getBalance(to);
  if (bal >= minLamports) return;
  const sig = await transferSol(from, to, minLamports - bal);
  console.log(`funded ${to.toBase58()} with ${sol(minLamports - bal)} SOL (${sig})`);
}

/** Claims 1,000 mUSDC from the pm-AMM devnet faucet (1 per wallet per hour). */
export async function faucetMusdc(wallet: PublicKey): Promise<void> {
  const res = await fetch(MUSDC_FAUCET_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: wallet.toBase58() }),
  });
  const text = await res.text();
  console.log(`mUSDC faucet for ${wallet.toBase58()}: HTTP ${res.status} ${text.slice(0, 200)}`);
  if (!res.ok) throw new Error(`mUSDC faucet failed: HTTP ${res.status}`);
}

/** Pyth Hermes request. HERMES_API_KEY (Pyth Pro key, from the environment or keys/hermes.env) is sent as a Bearer token. */
export async function hermes(path: string): Promise<any> {
  const headers: Record<string, string> = { accept: "application/json" };
  if (process.env.HERMES_API_KEY) {
    headers.authorization = `Bearer ${process.env.HERMES_API_KEY}`;
  }
  const res = await fetch(`${HERMES_URL}${path}`, { headers });
  if (!res.ok) throw new Error(`Hermes ${path} -> HTTP ${res.status} ${await res.text().catch(() => "")}`);
  return res.json();
}

/** Latest SOL/USD-style update: parsed price (USD float) and publish time, plus the base64 update blob. */
export async function latestUpdate(feedHex: string): Promise<{ price: number; conf: number; publishTime: number; base64: string }> {
  const j = await hermes(`/v2/updates/price/latest?ids%5B%5D=0x${feedHex}&encoding=base64&parsed=true`);
  const p = j.parsed[0].price;
  const scale = 10 ** Number(p.expo);
  return { price: Number(p.price) * scale, conf: Number(p.conf) * scale, publishTime: Number(p.publish_time), base64: j.binary.data[0] };
}
