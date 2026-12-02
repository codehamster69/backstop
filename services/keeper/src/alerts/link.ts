import { createPublicKey, verify } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import type { AlertStore } from "./store.js";
import { DEFAULT_NEAR_PCT } from "./store.js";

const SPKI_ED25519 = Buffer.from("302a300506032b6570032100", "hex");
const MAX_AGE = 600;

export type Action = "link" | "prefs" | "unlink";

/** The exact text the wallet signs. The web page builds the same string. */
export function signedText(a: { action: Action; nonce: string; nearPct: number; ts: number }): string {
  return `Backstop alerts\naction: ${a.action}\nnonce: ${a.nonce}\nnearPct: ${a.nearPct}\nts: ${a.ts}`;
}

export function verifyWallet(wallet: string, text: string, signatureB64: string): boolean {
  try {
    const key = createPublicKey({ key: Buffer.concat([SPKI_ED25519, new PublicKey(wallet).toBytes()]), format: "der", type: "spki" });
    return verify(null, Buffer.from(text, "utf8"), key, Buffer.from(signatureB64, "base64"));
  } catch {
    return false;
  }
}

export interface AlertRequest {
  wallet: string;
  action: Action;
  nonce: string;
  nearPct: number;
  ts: number;
  signature: string;
}

export function handleAlertRequest(store: AlertStore, body: AlertRequest, now: number, botName: string): { status: number; body: Record<string, unknown> } {
  const bad = (status: number, error: string) => ({ status, body: { error } });
  if (!body || typeof body.wallet !== "string" || typeof body.signature !== "string" || typeof body.nonce !== "string") return bad(400, "bad request");
  if (!["link", "prefs", "unlink"].includes(body.action)) return bad(400, "bad action");
  if (!/^[A-Za-z0-9]{8,40}$/.test(body.nonce)) return bad(400, "bad nonce");
  if (!Number.isFinite(body.ts) || Math.abs(now - body.ts) > MAX_AGE) return bad(400, "signature expired, sign again");
  const asked = Number.isFinite(body.nearPct) ? Number(body.nearPct) : DEFAULT_NEAR_PCT;
  const nearPct = Math.min(20, Math.max(0.5, asked));
  if (!verifyWallet(body.wallet, signedText({ action: body.action, nonce: body.nonce, nearPct: asked, ts: body.ts }), body.signature))
    return bad(401, "signature does not match this wallet");
  if (body.action === "unlink") {
    store.unlink(body.wallet);
    return { status: 200, body: { linked: false } };
  }
  if (body.action === "prefs") {
    if (!store.get(body.wallet)) return bad(404, "not linked");
    store.setNear(body.wallet, nearPct);
    return { status: 200, body: { linked: true, nearPct } };
  }
  store.addPending(body.nonce, { wallet: body.wallet, nearPct, exp: now + 900 }, now);
  return { status: 200, body: { link: `https://t.me/${botName}?start=${body.nonce}`, expiresIn: 900 } };
}

export function statusFor(store: AlertStore, wallet: string): Record<string, unknown> {
  const l = store.get(wallet);
  return l ? { linked: true, nearPct: l.nearPct, linkedAt: l.linkedAt } : { linked: false };
}
