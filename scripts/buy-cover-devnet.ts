// Buys cover as the devnet trader through the SDK (same call as the web app), with or without auto payout.
//   pnpm --filter @backstop/scripts exec tsx buy-cover-devnet.ts <touchMarket> <tokens> [auto=1]
import { BackstopClient } from "@backstop/sdk";
import { connection, loadKeypair, walletFor } from "./lib/common.js";

const [addr, tokens, auto] = [process.argv[2]!, Number(process.argv[3] ?? 5), process.argv[4] !== "0"];
const trader = loadKeypair("trader-devnet");
const c = new BackstopClient(connection, walletFor(trader), { cluster: "devnet" });
const market = (await c.fetchTouchMarkets()).find((m) => m.address === addr);
if (!market) throw new Error("market not found");
const quote = await c.quoteCover(market, tokens);
const sig = await c.buyCover(quote, 500, { autoPayout: auto });
console.log(JSON.stringify({ sig, premium: quote.premiumUsd, status: await c.fetchPayoutStatus(market) }));
