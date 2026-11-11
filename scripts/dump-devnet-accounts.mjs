// Dumps live devnet Backstop accounts (old layouts) plus what a test needs around them into
// tests/fixtures/accounts/devnet-snapshot.json, so tests/upgrade.test.ts can check that the
// upgraded program still loads and drives them (UP01 in-place upgrade safety).
// Usage: RPC_URL=https://api.devnet.solana.com node scripts/dump-devnet-accounts.mjs [touchMarket]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PublicKey } from "@solana/web3.js";

const RPC = process.env.RPC_URL ?? "https://api.devnet.solana.com";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "tests", "fixtures", "accounts");
const PROGRAM = new PublicKey(JSON.parse(readFileSync(join(ROOT, "packages", "sdk", "src", "idl", "backstop.json"), "utf8")).address);
const PM_AMM = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const TOKEN = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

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

const pda = (seeds, program = PROGRAM) => PublicKey.findProgramAddressSync(seeds, program)[0];
const ata = (mint, owner) => pda([owner.toBuffer(), TOKEN.toBuffer(), mint.toBuffer()], ATA_PROGRAM);

const all = await rpc("getProgramAccounts", [PROGRAM.toBase58(), { encoding: "base64" }]);
const data = (a) => Buffer.from(a.account.data[0], "base64");
const nowTs = Math.floor(Date.now() / 1000);

// An open, untouched TouchMarket (116 bytes) with the soonest end, unless one is named.
const touchMarkets = all.filter((a) => data(a).length === 116);
const pick =
  touchMarkets.find((a) => a.pubkey === process.argv[2]) ??
  touchMarkets
    .filter((a) => {
      const d = data(a);
      return Number(d.readBigInt64LE(89)) > nowTs + 3600 && d[97] === 0 && d[114] === 0;
    })
    .sort((a, b) => Number(data(a).readBigInt64LE(89) - data(b).readBigInt64LE(89)))[0];
if (!pick) throw new Error("no open TouchMarket on this cluster");
const pmMarket = new PublicKey(data(pick).subarray(8, 40));
const allocation = all.find((a) => data(a).length === 50);

const config = pda([Buffer.from("config")]);
const vault = pda([Buffer.from("vault")]);
const vaultAuthority = pda([Buffer.from("vault_authority")]);
const marketAuthority = pda([Buffer.from("authority")]);
const shareMint = pda([Buffer.from("share_mint")]);
const configData = Buffer.from((await rpc("getAccountInfo", [config.toBase58(), { encoding: "base64" }])).value.data[0], "base64");
const collateralMint = new PublicKey(configData.subarray(72, 104));
const pmPda = (seed) => pda([Buffer.from(seed), pmMarket.toBuffer()], PM_AMM);

const wanted = {
  config,
  vault,
  shareMint,
  vaultUsdc: ata(collateralMint, vaultAuthority),
  lockedShares: ata(shareMint, vaultAuthority),
  authorityUsdc: ata(collateralMint, marketAuthority),
  collateralMint,
  touchMarket: new PublicKey(pick.pubkey),
  pmMarket,
  yesMint: pmPda("yes_mint"),
  noMint: pmPda("no_mint"),
  pmVault: pmPda("vault"),
  ...(allocation ? { allocation: new PublicKey(allocation.pubkey) } : {}),
};

const accounts = {};
for (const [name, key] of Object.entries(wanted)) {
  const r = await rpc("getAccountInfo", [key.toBase58(), { encoding: "base64" }]);
  if (!r.value) throw new Error(`${name} ${key.toBase58()} not found`);
  accounts[name] = {
    address: key.toBase58(),
    owner: r.value.owner,
    lamports: r.value.lamports,
    data: r.value.data[0],
  };
}

mkdirSync(OUT, { recursive: true });
const file = join(OUT, "devnet-snapshot.json");
writeFileSync(file, JSON.stringify({ cluster: RPC.includes("devnet") ? "devnet" : RPC, dumpedAt: nowTs, accounts }, null, 2) + "\n");
console.log(`${file}: ${Object.keys(accounts).length} accounts (touch market ${pick.pubkey})`);
