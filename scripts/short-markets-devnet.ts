// Creates short SOL touch markets just beyond spot for end-to-end payout tests (keeper wallet, devnet).
//   pnpm --filter @backstop/scripts exec tsx short-markets-devnet.ts [minutes=12] [pct=0.002] [usdc=10]
// Prints one JSON line per market with its addresses.
import { BackstopClient, postAndCreateTouchMarket, PYTH_FEED_HEX } from "@backstop/sdk";
import { ComputeBudgetProgram } from "@solana/web3.js";
import { connection, hermes, loadKeypair, walletFor } from "./lib/common.js";

const minutes = Number(process.argv[2] ?? 12);
const pct = Number(process.argv[3] ?? 0.002);
const usdc = Number(process.argv[4] ?? 10);
const keeper = loadKeypair("keeper-devnet");
const c = new BackstopClient(connection, walletFor(keeper), { cluster: "devnet" });
const pm = await c.pm();
const config = await c.fetchConfig();

for (const direction of ["down", "up"] as const) {
  // A fresh update per market: the program wants one at most 120 s old.
  const j = await hermes(`/v2/updates/price/latest?ids%5B%5D=0x${PYTH_FEED_HEX.SOL}&encoding=base64&parsed=true`);
  const p = j.parsed[0].price;
  const spot = Number(p.price) * 10 ** Number(p.expo);
  const conf = Number(p.conf) * 10 ** Number(p.expo);
  const dist = Math.max(spot * pct, conf * 3);
  const barrier = Math.round((direction === "down" ? spot - dist : spot + dist) * 100) / 100;
  const endTs = Math.floor(Date.now() / 1000) + minutes * 60;
  const r = await postAndCreateTouchMarket(c, { asset: "SOL", direction, barrier, endTs, initialPriceBps: 5000 }, j.binary.data[0]);
  const dep = await pm.ix.depositLiquidity({ signer: keeper.publicKey, market: r.pmMarket, amount: Math.floor(usdc * 1e6), collateralMint: config.collateralMint });
  const sig = await c.sendTx([ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }), dep]);
  console.log(JSON.stringify({ direction, spot, conf, barrier, endTs, touchMarket: r.touchMarket.toBase58(), pmMarket: r.pmMarket.toBase58(), createSigs: r.signatures, seedSig: sig }));
}
