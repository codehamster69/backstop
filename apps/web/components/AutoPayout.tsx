"use client";

import { INSTANT_PAYOUT } from "@/lib/instantPayout";

/**
 * Opt-out for payout at the touch. The buy approves Backstop to sell the cover to the vault at 1 USDC
 * when the line is touched, so it pays to this wallet with no click. Unchecked, the cover stays as it
 * is and pays at expiry or through "Get paid now" in the portfolio. Hidden while the program does not
 * pay at the touch (`NEXT_PUBLIC_INSTANT_PAYOUT` off).
 */
export function AutoPayoutOption({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  if (!INSTANT_PAYOUT) return null;
  return (
    <label className="t-fine mt-3 flex cursor-pointer items-start gap-2.5 text-mist" data-testid="auto-payout">
      <input
        type="checkbox"
        className="mt-[3px] accent-[var(--brass)]"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        data-testid="auto-payout-toggle"
      />
      <span>
        <b className="font-normal text-bone">Pays to this wallet automatically when the line is touched.</b>{" "}
        {checked
          ? "Backstop can sell this cover to the vault for 1 USDC each, and nothing else."
          : "Off: you collect from your portfolio after the touch, or at expiry."}
      </span>
    </label>
  );
}

/** The truth about timing, one line, for the foot of the buy panels. */
export const PAYOUT_FOOTNOTE = INSTANT_PAYOUT
  ? "Paid from the vault reserve within about a minute of the touch. If the reserve is used up, cover pays at expiry. You can also sell it any time before."
  : "Cover pays at expiry. After a touch the cover token trades near 1 USDC, so you can sell it sooner.";
