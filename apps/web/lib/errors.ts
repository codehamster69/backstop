import { CLUSTER } from "./config";

const NETWORK_HELP =
  CLUSTER === "devnet"
    ? "Backstop runs on Solana devnet, and your wallet looks to be on a different network. Switch it to Devnet and try again. Phantom: Settings, Developer Settings, turn on Testnet Mode, then choose Solana Devnet. Solflare: Settings, Network, Devnet."
    : "Your wallet looks to be on a different network than Backstop. Switch it to Solana mainnet and try again.";

/** Turns SDK, RPC and wallet errors into plain words for a visitor. Unknown errors get a generic line; the raw text goes to the console. */
export function friendlyError(raw: string): string {
  const m = raw.toLowerCase();
  // Messages the app itself wrote for a visitor (see ChainData.preflight) pass through whole.
  if (/faucet\.solana\.com|use get test usdc/.test(m)) return raw;
  if (/user rejected|rejected the request|declined|cancell?ed|denied/.test(m)) return "You cancelled the request in your wallet. Nothing was sent.";
  if (/blockhash/.test(m) || /network mismatch|wrong network|genesis/.test(m)) return NETWORK_HELP;
  if (/not enough liquidity|no liquidity|no longer tradable/.test(m))
    return "This cover line cannot fill that much right now. Try a smaller amount, or come back after the next listing.";
  if (/no record of a prior credit|insufficient lamports|insufficient funds for fee/.test(m))
    return "Your wallet has no devnet SOL for network fees. Get free devnet SOL at faucet.solana.com (choose Devnet), then try again.";
  if (/slippage|0x1770|too little output|toolittleoutput|min.?output/.test(m))
    return "The price moved while you were signing, beyond your slippage setting. Raise slippage a little under Market details, or try again.";
  if (/insufficient|custom program error: 0x1\b/.test(m))
    return "Your wallet does not have enough test USDC (or SOL for fees) for this. Use Get test USDC at the top of the page and try again.";
  if (/walletsigntransactionerror|walletsendtransactionerror|walletaccounterror|walletconfigerror|unexpected error|not supported|unsupported/.test(m))
    return "Your wallet refused to sign this devnet transaction (it may not support the devnet network). Try Phantom or Solflare set to Devnet.";
  if (/429|too many requests|failed to fetch|network request failed|timeout|timed out/.test(m))
    return "The network is busy right now. Wait a moment and try again.";
  // Short plain sentences (our own messages) pass through; anything with JSON, hex, program logs or a stack does not.
  if (raw.length < 140 && !/[{}\[\]]|0x[0-9a-f]{2,}|\bat \w|rpc|simulation failed|program |error:/i.test(raw)) return raw;
  if (typeof console !== "undefined") console.warn("[backstop] unhandled error:", raw);
  return "Something went wrong and nothing was sent. Please try again in a moment.";
}
