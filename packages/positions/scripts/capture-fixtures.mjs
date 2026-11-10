// Re-captures fixtures/jupiter-positions.json from mainnet: raw Position and Custody
// account bytes plus what perps-api.jup.ag reports for the same position at the same time.
// Usage: node scripts/capture-fixtures.mjs <wallet>:<positionPubkey> ...
import { writeFileSync } from "node:fs";

const RPC = process.env.RPC_URL ?? "https://api.mainnet-beta.solana.com";
const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58(b) {
  let z = 0;
  while (z < b.length && b[z] === 0) z++;
  const d = [];
  for (let i = z; i < b.length; i++) {
    let c = b[i];
    for (let j = 0; j < d.length; j++) { c += d[j] << 8; d[j] = c % 58; c = (c / 58) | 0; }
    while (c > 0) { d.push(c % 58); c = (c / 58) | 0; }
  }
  return "1".repeat(z) + d.reverse().map((x) => ALPHABET[x]).join("");
}
const rpc = async (method, params) =>
  (await (await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json()).result;
const account = async (a) => (await rpc("getAccountInfo", [a, { encoding: "base64" }])).value.data[0];

const out = { capturedAt: new Date().toISOString(), positions: [], custodies: {} };
for (const arg of process.argv.slice(2)) {
  const [wallet, pubkey] = arg.split(":");
  const api = await (await fetch(`https://perps-api.jup.ag/v1/positions?walletAddress=${wallet}`)).json();
  const expected = api.dataList.find((p) => p.positionPubkey === pubkey);
  const data = await account(pubkey);
  const raw = Buffer.from(data, "base64");
  for (const off of [72, 104]) {
    const k = b58(raw.subarray(off, off + 32));
    out.custodies[k] ??= await account(k);
  }
  out.positions.push({ wallet, pubkey, data, expected });
}
writeFileSync(new URL("../fixtures/jupiter-positions.json", import.meta.url), JSON.stringify(out, null, 2));
