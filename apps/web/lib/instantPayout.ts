// NEXT_PUBLIC_INSTANT_PAYOUT=true means the program pays at the touch from the vault reserve (UP01); otherwise cover
// pays at expiry. Pages that describe payout timing read this so their wording is true in both states.
export const INSTANT_PAYOUT = process.env.NEXT_PUBLIC_INSTANT_PAYOUT === "true";
