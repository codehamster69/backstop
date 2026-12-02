// All config comes from env vars listed in the root .env.example.

export type Cluster = "devnet" | "mainnet-beta";

export const CLUSTER: Cluster =
  process.env.NEXT_PUBLIC_CLUSTER === "mainnet-beta" ? "mainnet-beta" : "devnet";

// "live" reads the chain through ChainData; anything else runs on the mock layer.
export const DATA_MODE: "mock" | "live" = process.env.NEXT_PUBLIC_DATA === "live" ? "live" : "mock";

export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || "";

const PUBLIC_RPC = { devnet: "https://api.devnet.solana.com", "mainnet-beta": "https://api.mainnet-beta.solana.com" } as const;

/**
 * The browser's chain RPC. `NEXT_PUBLIC_RPC_URL` may be a same-site path such as `/api/rpc` (a server proxy that keeps
 * the provider key off the page); it resolves against the page origin, and on the server falls back to the public RPC.
 */
export function rpcEndpoint(url: string = RPC_URL): string {
  if (!url) return PUBLIC_RPC[CLUSTER];
  if (!url.startsWith("/")) return url;
  return typeof window === "undefined" ? PUBLIC_RPC[CLUSTER] : window.location.origin + url;
}

/** Subscriptions (transaction confirmations) can't go through the HTTP proxy, so they use the public websocket. */
export function rpcWsEndpoint(url: string = RPC_URL): string | undefined {
  return url.startsWith("/") ? PUBLIC_RPC[CLUSTER].replace("https://", "wss://") : undefined;
}
export const MAINNET_RPC_URL = process.env.NEXT_PUBLIC_MAINNET_RPC_URL || "";

export const PM_AMM_FAUCET_URL = "https://pm-amm-devnet.vercel.app";

export function explorerAddressUrl(address: string, cluster: Cluster = CLUSTER): string {
  return `https://explorer.solana.com/address/${address}${cluster === "devnet" ? "?cluster=devnet" : ""}`;
}

export function explorerTxUrl(signature: string, cluster: Cluster = CLUSTER): string {
  const suffix = cluster === "devnet" ? "?cluster=devnet" : "";
  return `https://explorer.solana.com/tx/${signature}${suffix}`;
}

/** Solscan link for a transaction on the active cluster (mainnet has no query string). */
export function solscanTxUrl(signature: string, cluster: Cluster = CLUSTER): string {
  const suffix = cluster === "devnet" ? "?cluster=devnet" : "";
  return `https://solscan.io/tx/${signature}${suffix}`;
}
