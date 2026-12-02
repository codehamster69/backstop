"use client";

// Wick alerts (HW05): link a Telegram chat to your wallet with one signed message. No custody, no transaction.

import { useCallback, useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useApp } from "@/components/Providers";
import { ConnectPrompt, ErrorNote, PageTitle } from "@/components/ui";
import { newNonce, signedText, type AlertAction } from "@/lib/alertsText";

interface Status {
  linked?: boolean;
  nearPct?: number;
  bot?: string;
  error?: string;
}

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));

export default function AlertsPage() {
  const { account } = useApp();
  const wallet = useWallet();
  const [status, setStatus] = useState<Status | null>(null);
  const [near, setNear] = useState("2");
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const address = account.address;

  const load = useCallback(async () => {
    if (!address) return;
    try {
      const r = await fetch(`/api/alerts?wallet=${address}`, { cache: "no-store" });
      const s = (await r.json()) as Status;
      setStatus(s);
      if (s.nearPct) setNear(String(s.nearPct));
    } catch {
      setStatus({ error: "unreachable" });
    }
  }, [address]);

  useEffect(() => {
    setLink(null);
    setStatus(null);
    void load();
  }, [load]);

  // After the Telegram link is opened, keep checking until the bot has bound the chat.
  useEffect(() => {
    if (!link || status?.linked) return;
    const t = setInterval(() => void load(), 4000);
    return () => clearInterval(t);
  }, [link, status?.linked, load]);

  async function act(action: AlertAction) {
    if (!address || !wallet.signMessage) {
      setErr("This wallet cannot sign messages. Try Phantom or Solflare.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const nearPct = Math.min(20, Math.max(0.5, Number(near) || 2));
      const nonce = newNonce();
      const ts = Math.floor(Date.now() / 1000);
      const sig = await wallet.signMessage(new TextEncoder().encode(signedText({ action, nonce, nearPct, ts })));
      const r = await fetch("/api/alerts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: address, action, nonce, nearPct, ts, signature: b64(sig) }),
      });
      const j = (await r.json()) as { link?: string; error?: string };
      if (!r.ok) throw new Error(j.error ?? "something went wrong");
      if (j.link) {
        setLink(j.link);
        window.open(j.link, "_blank", "noopener");
      }
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page flex flex-col gap-6">
      <PageTitle
        title="Wick alerts"
        sub="Get a Telegram message when the price nears your line, when your cover is touched, when you are paid, and when a cover is about to expire."
      />
      <div className="card-pad flex max-w-[62ch] flex-col gap-4">
        <p className="text-mist" data-testid="alerts-privacy">
          Linking asks your wallet to sign a short message. It is not a transaction and gives no access to funds. We store only your wallet address, your Telegram chat id and your settings.
        </p>
        {!address ? (
          <ConnectPrompt inset message="Connect a wallet to link Telegram." />
        ) : status?.error === "unreachable" || (status?.error && !("linked" in status)) ? (
          <ErrorNote message="Alerts are not available right now. Try again soon." onRetry={() => void load()} />
        ) : (
          <>
            <label className="flex flex-col gap-1 text-sm text-mist">
              Alert me when the price is within this many percent of my line
              <input className="input w-28" inputMode="decimal" value={near} onChange={(e) => setNear(e.target.value)} aria-label="Percent from the line" />
            </label>
            {status?.linked ? (
              <div className="flex flex-wrap items-center gap-3">
                <span data-testid="alerts-linked">Linked to Telegram. Alerting within {status.nearPct}% of a line.</span>
                <button className="btn-primary" disabled={busy} onClick={() => void act("prefs")}>
                  Save setting
                </button>
                <button className="underline underline-offset-[3px]" disabled={busy} onClick={() => void act("unlink")}>
                  Unlink
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-start gap-3">
                <button className="btn-primary" disabled={busy} onClick={() => void act("link")} data-testid="alerts-link">
                  {busy ? "Waiting for your wallet…" : "Link Telegram"}
                </button>
                {link && (
                  <p className="text-sm text-mist">
                    Telegram should have opened. If not,{" "}
                    <a className="underline underline-offset-[3px]" href={link} target="_blank" rel="noopener noreferrer">
                      open the link
                    </a>{" "}
                    and press Start. This page updates when it is linked.
                  </p>
                )}
              </div>
            )}
          </>
        )}
        {err && <ErrorNote message={err} />}
      </div>
    </div>
  );
}
