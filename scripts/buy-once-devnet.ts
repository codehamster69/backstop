// Buys a small amount of cover on the most liquid active market as the devnet trader, so a page open in
// live mode sees its liquidity figure change. Used to check that a changed value ticks once.
import { BackstopClient } from "@backstop/sdk";
import { connection, loadKeypair, walletFor } from "./lib/common.js";

const trader = loadKeypair("trader-devnet");
const c = new BackstopClient(connection, walletFor(trader), { cluster: "devnet" });
const [m] = (await c.fetchTouchMarkets({ activeOnly: true })).sort((a, b) => b.liquidityUsd - a.liquidityUsd);
if (!m) throw new Error("no active market");
const quote = await c.quoteCover(m, Number(process.argv[2] ?? 2));
console.log("buy:", await c.buyCover(quote, 500));
