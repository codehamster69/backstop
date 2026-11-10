// Settles whatever earlier (possibly failed) e2e runs left behind, so the vault can return to Open:
// resolve ended markets, settle their vault allocations, end the epoch if nothing is outstanding.
import type { BackstopClient } from "@backstop/sdk";
import { PublicKey } from "@solana/web3.js";

const short = (e: unknown) => (e as Error).message.slice(0, 100);

export async function cleanupVault(keeper: BackstopClient): Promise<void> {
  const cfg = await keeper.fetchConfig();
  const now = Math.floor(Date.now() / 1000);
  for (const m of await keeper.fetchTouchMarkets()) {
    if (!m.resolved && now >= m.endTs + (m.touched ? 0 : cfg.graceSecs) + 2) {
      try {
        console.log(`cleanup: resolve ${m.address}: ${await keeper.resolve(new PublicKey(m.address))}`);
      } catch (e) {
        console.log(`cleanup: resolve ${m.address} skipped: ${short(e)}`);
      }
    }
  }
  for (const m of await keeper.fetchTouchMarkets()) {
    if (!m.resolved) continue;
    try {
      console.log(`cleanup: settle ${m.pmMarket}: ${await keeper.settle(new PublicKey(m.pmMarket))}`);
    } catch {
      /* not allocated or already settled */
    }
  }
  const v = await keeper.fetchVault();
  if (v.state === "live") {
    try {
      console.log(`cleanup: end_epoch: ${await keeper.endEpoch()}`);
    } catch (e) {
      console.log(`cleanup: end_epoch skipped (allocations still outstanding): ${short(e)}`);
    }
  }
}
