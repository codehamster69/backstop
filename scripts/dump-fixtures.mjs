// Dumps the three external programs the local tests need from a cluster into
// tests/fixtures/programs/*.so (same bytes `solana program dump` produces).
// Usage: RPC_URL=https://api.devnet.solana.com node scripts/dump-fixtures.mjs
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RPC = process.env.RPC_URL ?? "https://api.devnet.solana.com";
const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "tests", "fixtures", "programs");
const PROGRAMS = {
  "pm_amm.so": "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y",
  "mpl_token_metadata.so": "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s",
  "pyth_receiver.so": "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ",
};
const PROGRAMDATA_HEADER = 45; // enum(4) + slot(8) + option<authority>(1+32)

async function rpc(method, params) {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const json = await res.json();
  if (json.error) throw new Error(`${method}: ${JSON.stringify(json.error)}`);
  return json.result;
}

async function account(addr) {
  const r = await rpc("getAccountInfo", [addr, { encoding: "base64" }]);
  if (!r.value) throw new Error(`account ${addr} not found`);
  return Buffer.from(r.value.data[0], "base64");
}

mkdirSync(OUT, { recursive: true });
for (const [file, programId] of Object.entries(PROGRAMS)) {
  const prog = await account(programId);
  // Program account: enum(4)=2 then programdata address (32).
  const programData = prog.subarray(4, 36);
  const bs58 = base58(programData);
  const pd = await account(bs58);
  const elf = pd.subarray(PROGRAMDATA_HEADER);
  writeFileSync(join(OUT, file), elf);
  console.log(`${file}: ${elf.length} bytes (${programId})`);
}

function base58(bytes) {
  const A = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = BigInt("0x" + Buffer.from(bytes).toString("hex"));
  let s = "";
  while (n > 0n) { s = A[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b === 0) s = "1" + s; else break; }
  return s;
}
