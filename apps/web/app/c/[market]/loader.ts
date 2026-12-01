import { cache } from "react";
import { PublicKey } from "@solana/web3.js";
import { clientFor, resolveMarket, serverConnection } from "@/lib/coverServer";

/** Share-page data, memoized per request so metadata, OG image and page share one load. */
export const loadLine = cache(async (key: string) => {
  try {
    const client = clientFor(serverConnection(), PublicKey.default);
    const market = await resolveMarket(key, client);
    return market;
  } catch {
    return null;
  }
});
