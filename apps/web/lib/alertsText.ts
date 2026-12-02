// Same text the keeper verifies (services/keeper/src/alerts/link.ts). Keep the two in step.
export type AlertAction = "link" | "prefs" | "unlink";

export function signedText(a: { action: AlertAction; nonce: string; nearPct: number; ts: number }): string {
  return `Backstop alerts\naction: ${a.action}\nnonce: ${a.nonce}\nnearPct: ${a.nearPct}\nts: ${a.ts}`;
}

export function newNonce(): string {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
