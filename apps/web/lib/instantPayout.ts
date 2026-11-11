// NEXT_PUBLIC_INSTANT_PAYOUT=1 (or "true") means the program pays at the touch from the vault reserve (UP01); otherwise cover
// pays at expiry. Pages that describe payout timing read this so their wording is true in both states.
const raw = (process.env.NEXT_PUBLIC_INSTANT_PAYOUT ?? "").toLowerCase();
export const INSTANT_PAYOUT = raw === "true" || raw === "1";
