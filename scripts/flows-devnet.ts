// Drives the same SDK calls the web UI makes, as the devnet trader wallet, against the live markets:
// quote -> buy -> holdings -> sell part -> vault deposit -> vault withdraw. Claim is covered by e2e-devnet.ts.
//   pnpm --filter @backstop/scripts exec tsx flows-devnet.ts
import { BackstopClient } from "@backstop/sdk";
import { connection, faucetMusdc, loadKeypair, sleep, walletFor } from "./lib/common.js";

const trader = loadKeypair("trader-devnet");
const c = new BackstopClient(connection, walletFor(trader), { cluster: "devnet" });
const failures: string[] = [];
const check = (ok: boolean, msg: string) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${msg}`);
  if (!ok) failures.push(msg);
};
const step = async <T>(label: string, f: () => Promise<T>): Promise<T | undefined> => {
  try {
    const r = await f();
    console.log(`  ${label}: ${typeof r === "string" ? r : JSON.stringify(r)}`);
    return r;
  } catch (e) {
    check(false, `${label}: ${(e as Error).message.slice(0, 200)}`);
  }
};
const held = async (addr: string) =>
  (await c.fetchCovers(trader.publicKey)).find((x) => x.market.address === addr)?.tokens ?? 0;

const markets = (await c.fetchTouchMarkets({ activeOnly: true })).sort((a, b) => b.liquidityUsd - a.liquidityUsd);
console.log(`active markets: ${markets.length}, best liquidity $${markets[0]?.liquidityUsd.toFixed(2)}`);
const m = markets[0];
if (m) {
  const quote = await step("quoteCover(1)", () => c.quoteCover(m, 1));
  if (quote) {
    const before = await held(m.address);
    const sig = await step("buyCover", () => c.buyCover(quote, 500));
    await sleep(2000);
    const after = await held(m.address);
    check(!!sig && after > before, `buy: holdings ${before} -> ${after}`);
    const proceeds = await step("quoteSell(0.5)", () => c.quoteSell(m, 0.5));
    const sell = await step("sellCover(0.5)", () => c.sellCover(m, 0.5, 500));
    await sleep(2000);
    const left = await held(m.address);
    check(!!sell && left < after && left > 0, `sell: holdings ${after} -> ${left} (quoted proceeds ${proceeds})`);
  }
}

const v0 = await c.fetchVault();
console.log(`vault: ${JSON.stringify(v0)}`);
if (v0.state !== "open") console.log("vault is Live, skipping deposit/withdraw");
else {
  await faucetMusdc(trader.publicKey).catch(() => {});
  await sleep(3000);
  const dep = await step("vaultDeposit(10)", () => c.vaultDeposit(10));
  const v1 = await c.fetchVault();
  check(!!dep && v1.userShares > v0.userShares, `deposit: shares ${v0.userShares} -> ${v1.userShares}`);
  const wd = await step("vaultWithdraw", () => c.vaultWithdraw(v1.userShares - v0.userShares));
  const v2 = await c.fetchVault();
  check(!!wd && v2.userShares <= v0.userShares + 1e-6, `withdraw: shares ${v1.userShares} -> ${v2.userShares}`);
}
console.log(failures.length ? `FAILED: ${failures.length}` : "ALL PASSED");
process.exit(failures.length ? 1 : 0);
