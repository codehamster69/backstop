"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ButtonHTMLAttributes } from "react";
import { DATA_MODE } from "@/lib/config";
import type { TxState } from "@/lib/hooks";
import { LineLoader } from "./ui";
import { walletSignal } from "./walletSignal";

export type TxStage = "idle" | "wallet" | "confirming";

/** How long the demo wallet "approves" for in mock mode, where nothing actually signs. */
const MOCK_WALLET_MS = 260;

/**
 * Stage of a transaction for its button. Live: "wallet" until the wallet has signed, then "confirming".
 * Mock: no wallet exists, so the first moments stand in for the approval.
 */
export function useTxStage(status: TxState["status"]): TxStage {
  const signedNow = useSyncExternalStore(walletSignal.subscribe, walletSignal.signedCount, () => 0);
  const base = useRef(0);
  const [mockSigned, setMockSigned] = useState(false);
  const pending = status === "pending";
  if (!pending) base.current = signedNow;
  useEffect(() => {
    if (!pending) return setMockSigned(false);
    if (DATA_MODE !== "mock") return;
    const t = setTimeout(() => setMockSigned(true), MOCK_WALLET_MS);
    return () => clearTimeout(t);
  }, [pending]);
  if (!pending) return "idle";
  const signed = DATA_MODE === "mock" ? mockSigned : signedNow > base.current;
  return signed ? "confirming" : "wallet";
}

/**
 * A button for a transaction. The label is "Waiting for wallet", then "Confirming" with the edge loader, and the button
 * keeps the width of its widest label so nothing around it moves. Put the success object next to it, not inside.
 */
export function TxButton({
  status,
  idle,
  className = "btn-primary",
  ...rest
}: { status: TxState["status"]; idle: string } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children">) {
  const stage = useTxStage(status);
  return (
    <button className={className} aria-busy={stage !== "idle"} {...rest}>
      <span className="txb" data-a={idle} data-b="Waiting for wallet">
        {stage === "idle" ? idle : stage === "wallet" ? "Waiting for wallet" : "Confirming"}
      </span>
      {stage === "confirming" && <LineLoader />}
    </button>
  );
}
