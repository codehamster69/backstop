// All config comes from env vars listed in the root .env.example.

export type Cluster = "devnet" | "mainnet-beta";

export const CLUSTER: Cluster =
  process.env.NEXT_PUBLIC_CLUSTER === "mainnet-beta" ? "mainnet-beta" : "devnet";

// "live" reads the chain through ChainData; anything else runs on the mock layer.
export const DATA_MODE: "mock" | "live" = process.env.NEXT_PUBLIC_DATA === "live" ? "live" : "mock";

export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || "";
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
