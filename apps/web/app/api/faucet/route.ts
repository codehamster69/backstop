// Trial faucet (devnet only): 0.02 devnet SOL and 200 test USDC for a wallet, once per 24 hours.
// Server-only secret FAUCET_KEYPAIR (JSON array) is the treasury. Limits are read from the treasury's own
// transaction memos (see lib/faucet.ts), so nothing is stored anywhere else.
import { USDC_MINTS } from "@backstop/sdk";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { CLUSTER } from "@/lib/config";
import { DEFAULT_LIMITS, FAUCET_WINDOW_SECS, REFUSAL_TEXT, claimMemo, decide, parseClaim, waitText, type Claim } from "@/lib/faucet";
import { devnetRpcUrls, withRpcFailover } from "@/lib/priceFallback";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const SOL_AMOUNT = Number(process.env.FAUCET_SOL ?? "0.02");
const USDC_AMOUNT = Number(process.env.FAUCET_USDC ?? "200");
const limits = {
  ...DEFAULT_LIMITS,
  daily: Number(process.env.FAUCET_DAILY_CLAIMS ?? DEFAULT_LIMITS.daily),
  perIp: Number(process.env.FAUCET_PER_IP ?? DEFAULT_LIMITS.perIp),
};
/** Keeps the treasury able to pay fees and one more account rent after a claim. */
const SOL_RESERVE = 0.05;

const noStore = { "Cache-Control": "no-store" };
const fail = (status: number, error: string, extra: Record<string, unknown> = {}) => NextResponse.json({ error, ...extra }, { status, headers: noStore });

function treasury(): Keypair | null {
  const raw = process.env.FAUCET_KEYPAIR;
  if (!raw) return null;
  try {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
  } catch {
    return null;
  }
}

// HW02: first entry of PROOF_RPC_URL (comma-separated list allowed); see lib/priceFallback.ts.
const connection = () => new Connection(devnetRpcUrls()[0]!, "confirmed");

function ipHashOf(req: Request): string {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
  return createHash("sha256").update(`${process.env.FAUCET_SALT ?? "backstop"}:${ip}`).digest("hex").slice(0, 10);
}

// FN01: the first RPC (OrbitFlare) has no transaction history, so reading claims from the memos failed and /try was down.
// History reads go through the failover list (history-capable public devnet RPC last).
async function history(_conn: Connection, key: PublicKey, now: number): Promise<Claim[]> {
  const sigs = await withRpcFailover(devnetRpcUrls(), (c) => c.getSignaturesForAddress(key, { limit: 1000 }, "confirmed"));
  const out: Claim[] = [];
  for (const s of sigs) {
    if (s.err || !s.blockTime || now - s.blockTime >= FAUCET_WINDOW_SECS) continue;
    const c = parseClaim(s.memo, s.blockTime);
    if (c) out.push(c);
  }
  return out;
}

async function balances(conn: Connection, key: PublicKey) {
  const ata = getAssociatedTokenAddressSync(USDC_MINTS.devnet, key, true);
  const [lamports, token] = await Promise.all([
    conn.getBalance(key, "confirmed"),
    conn.getTokenAccountBalance(ata, "confirmed").catch(() => null),
  ]);
  return { sol: lamports / 1e9, usdc: token?.value.uiAmount ?? 0 };
}

/** Status for the /try page: is the faucet open, what it gives, and (with ?wallet=) when this wallet may claim. */
export async function GET(req: Request) {
  if (CLUSTER !== "devnet") return fail(404, "The trial faucet exists on devnet only.");
  const kp = treasury();
  if (!kp) return fail(503, "The trial faucet is not set up yet.", { open: false });
  const conn = connection();
  const now = Math.floor(Date.now() / 1000);
  try {
    const [claims, bal] = await Promise.all([history(conn, kp.publicKey, now), balances(conn, kp.publicKey)]);
    const wallet = new URL(req.url).searchParams.get("wallet")?.trim();
    const mine = wallet ? decide(now, wallet, ipHashOf(req), claims, limits) : null;
    const low = bal.sol < SOL_AMOUNT + SOL_RESERVE || bal.usdc < USDC_AMOUNT;
    return NextResponse.json(
      {
        open: !low && claims.length < limits.daily,
        low,
        solAmount: SOL_AMOUNT,
        usdcAmount: USDC_AMOUNT,
        claimsLeftToday: Math.max(0, limits.daily - claims.length),
        treasury: kp.publicKey.toBase58(),
        you: mine && { ok: mine.ok, reason: mine.reason, retryAt: mine.retryAt },
      },
      { headers: noStore },
    );
  } catch {
    return fail(502, "Could not read the faucet right now. Try again in a moment.");
  }
}

const inflight = new Set<string>();

export async function POST(req: Request) {
  if (CLUSTER !== "devnet") return fail(404, "The trial faucet exists on devnet only.");
  const kp = treasury();
  if (!kp) return fail(503, "The trial faucet is not set up yet.");
  let wallet: PublicKey;
  try {
    const body = (await req.json()) as { wallet?: string };
    wallet = new PublicKey(String(body.wallet ?? "").trim());
  } catch {
    return fail(400, "That does not look like a Solana wallet address.");
  }
  const w = wallet.toBase58();
  if (inflight.has(w)) return fail(429, "A claim for this wallet is already in progress.");
  inflight.add(w);
  try {
    const conn = connection();
    const now = Math.floor(Date.now() / 1000);
    const ip = ipHashOf(req);
    const [claims, bal] = await Promise.all([history(conn, kp.publicKey, now), balances(conn, kp.publicKey)]);
    const d = decide(now, w, ip, claims, limits);
    if (!d.ok) return fail(429, `${REFUSAL_TEXT[d.reason!]} ${waitText(d.retryAt! - now)}.`, { reason: d.reason, retryAt: d.retryAt });
    if (bal.sol < SOL_AMOUNT + SOL_RESERVE || bal.usdc < USDC_AMOUNT)
      return fail(503, "Trial funds are being refilled, try again shortly. In the meantime you can get free devnet SOL at faucet.solana.com and test USDC at pm-amm-devnet.vercel.app.", { reason: "low" });

    const mint = USDC_MINTS.devnet;
    const from = getAssociatedTokenAddressSync(mint, kp.publicKey, true);
    const to = getAssociatedTokenAddressSync(mint, wallet, true);
    const tx = new Transaction().add(
      SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: wallet, lamports: Math.round(SOL_AMOUNT * 1e9) }),
      createAssociatedTokenAccountIdempotentInstruction(kp.publicKey, to, wallet, mint),
      createTransferCheckedInstruction(from, mint, to, kp.publicKey, Math.round(USDC_AMOUNT * 1e6), 6),
      new TransactionInstruction({ programId: MEMO_PROGRAM, keys: [], data: Buffer.from(claimMemo(ip, w), "utf8") }),
    );
    const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
    tx.feePayer = kp.publicKey;
    tx.recentBlockhash = blockhash;
    tx.sign(kp);
    const signature = await conn.sendRawTransaction(tx.serialize());
    await conn.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
    return NextResponse.json({ ok: true, signature, sol: SOL_AMOUNT, usdc: USDC_AMOUNT }, { headers: noStore });
  } catch {
    return fail(502, "The faucet could not send right now. Nothing was taken from you; try again in a moment.");
  } finally {
    inflight.delete(w);
  }
}
