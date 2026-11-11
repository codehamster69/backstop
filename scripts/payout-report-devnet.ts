// Prints the touch -> payout timeline for the trader wallet's paid covers (devnet).
//   pnpm --filter @backstop/scripts exec tsx payout-report-devnet.ts [owner]
import { BackstopClient } from "@backstop/sdk";
import { PublicKey } from "@solana/web3.js";
import { connection, loadKeypair, walletFor } from "./lib/common.js";

const trader = loadKeypair("trader-devnet");
const owner = process.argv[2] ? new PublicKey(process.argv[2]) : trader.publicKey;
const c = new BackstopClient(connection, walletFor(trader), { cluster: "devnet" });
for (const p of await c.fetchPaidCovers(owner)) {
  const m = p.market;
  console.log(
    JSON.stringify({
      market: m.address,
      line: `${m.asset} ${m.direction} ${m.barrier}`,
      touchPrice: m.touchPrice,
      touchPublishTime: m.touchTime,
      paidBlockTime: p.time,
      secondsFromTouchPublish: m.touchTime ? p.time - m.touchTime : null,
      usdc: p.usdc,
      automatic: p.delegated,
      signature: p.signature,
    }),
  );
}
