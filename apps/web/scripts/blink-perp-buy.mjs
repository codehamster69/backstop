// Runs the "Cover my perp" Blink the way a Blink client does: actions.json -> GET the card for a perp wallet ->
// POST the first buy button with the buyer as `account` -> sign the returned transaction -> send it to devnet.
// Usage: BUYER_KEYPAIR=<path to throwaway devnet key json> SITE=<url> node apps/web/scripts/blink-perp-buy.mjs <perp wallet> [button index]
import fs from "node:fs";
import { Connection, Keypair, Transaction } from "@solana/web3.js";

const site = (process.env.SITE ?? "https://backstop.hokora.xyz").replace(/\/$/, "");
const perpWallet = process.argv[2];
const pick = Number(process.argv[3] ?? 0);
if (!perpWallet || !process.env.BUYER_KEYPAIR) throw new Error("usage: BUYER_KEYPAIR=key.json SITE=url node blink-perp-buy.mjs <perp wallet> [button]");
const buyer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(process.env.BUYER_KEYPAIR, "utf8"))));

const json = async (res) => {
  const body = await res.json();
  if (!res.ok) throw new Error(`${res.status} ${body.message ?? JSON.stringify(body)}`);
  return body;
};
const rules = (await json(await fetch(`${site}/actions.json`))).rules;
const path = `/perp/${perpWallet}`;
const rule = rules.find((r) => r.pathPattern === "/perp/*");
if (!rule) throw new Error("actions.json has no /perp/* rule");
const apiUrl = `${site}${rule.apiPath.replace("*", perpWallet)}`;
console.log("share link", `${site}${path}`, "->", apiUrl);
const card = await json(await fetch(apiUrl));
console.log("card:", card.title, "\n ", card.description);
const buttons = (card.links?.actions ?? []).filter((a) => a.type === "transaction");
buttons.forEach((b, i) => console.log(`  [${i}] ${b.label}`));
const button = buttons[pick];
if (!button) throw new Error("no buy button on this card");
const post = await json(await fetch(button.href, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ account: buyer.publicKey.toBase58() }) }));
console.log("action message:", post.message);
const tx = Transaction.from(Buffer.from(post.transaction, "base64"));
tx.partialSign(buyer);
const conn = new Connection(process.env.RPC_URL ?? "https://api.devnet.solana.com", "confirmed");
const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: false });
await conn.confirmTransaction({ signature: sig, blockhash: tx.recentBlockhash, lastValidBlockHeight: (await conn.getLatestBlockhash()).lastValidBlockHeight }, "confirmed");
console.log("buyer", buyer.publicKey.toBase58(), "signature", sig, `https://explorer.solana.com/tx/${sig}?cluster=devnet`);
