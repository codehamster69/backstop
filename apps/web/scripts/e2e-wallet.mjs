// Drives the real UI with a throwaway devnet keypair exposed as an injected Wallet Standard wallet that behaves like MetaMask
// (mainnet chain only, no devnet). Follows buy and sell to confirmation on devnet. No keys are committed.
//   TEST_WALLET_KEYPAIR=/path/to/keypair.json SITE=https://backstop.hokora.xyz node scripts/e2e-wallet.mjs [marketAddress]
// Env: THROW_DEVNET=1 makes the wallet throw when asked to sign for devnet (a wallet that lists but mishandles it). SITE (default https://backstop.hokora.xyz), CHAINS (comma list the shim reports, default solana:mainnet), AMOUNT (default 10), SHOT (screenshot path).
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const { Keypair, Transaction, VersionedTransaction } = require("@solana/web3.js");

const SITE = process.env.SITE ?? "https://backstop.hokora.xyz";
const CHAINS = (process.env.CHAINS ?? "solana:mainnet").split(",");
const AMOUNT = process.env.AMOUNT ?? "10";
const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(process.env.TEST_WALLET_KEYPAIR, "utf8"))));
const THROW_DEVNET = process.env.THROW_DEVNET === "1";
const seen = { signChains: [], errors: [] };

// Runs in the page before any script: registers a Wallet Standard wallet.
const shim = ([address, pub, chains, throwDevnet]) => {
  const account = { address, publicKey: new Uint8Array(pub), chains, features: ["solana:signTransaction"] };
  const wallet = {
    version: "1.0.0",
    name: "Test Wallet",
    icon: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSIxNiIgaGVpZ2h0PSIxNiI+PHJlY3Qgd2lkdGg9IjE2IiBoZWlnaHQ9IjE2IiBmaWxsPSIjODg4Ii8+PC9zdmc+",
    chains,
    accounts: [account],
    features: {
      "standard:connect": { version: "1.0.0", connect: async () => ({ accounts: [account] }) },
      "standard:disconnect": { version: "1.0.0", disconnect: async () => {} },
      "standard:events": { version: "1.0.0", on: () => () => {} },
      "solana:signTransaction": {
        version: "1.0.0",
        supportedTransactionVersions: ["legacy", 0],
        signTransaction: async (...inputs) => {
          if (throwDevnet && inputs.some((i) => i.chain === "solana:devnet")) throw new Error("Unexpected error");
          return Promise.all(inputs.map(async (i) => ({ signedTransaction: new Uint8Array(await window.__sign(Array.from(i.transaction), i.chain ?? null)) })));
        },
      },
    },
  };
  const register = (api) => api.register(wallet);
  window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail: register }));
  window.addEventListener("wallet-standard:app-ready", (e) => register(e.detail));
  try {
    localStorage.setItem("walletName", JSON.stringify("Test Wallet"));
  } catch {}
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
await ctx.exposeFunction("__sign", (bytes, chain) => {
  seen.signChains.push(chain);
  const buf = Buffer.from(bytes);
  try {
    const t = Transaction.from(buf);
    t.partialSign(kp);
    return Array.from(t.serialize({ requireAllSignatures: false, verifySignatures: false }));
  } catch {
    const v = VersionedTransaction.deserialize(buf);
    v.sign([kp]);
    return Array.from(v.serialize());
  }
});
await ctx.addInitScript(shim, [kp.publicKey.toBase58(), Array.from(kp.publicKey.toBytes()), CHAINS, THROW_DEVNET]);
const page = await ctx.newPage();
page.on("console", (m) => {
  if (m.type() === "error" || /backstop/.test(m.text())) seen.errors.push(m.text().slice(0, 300));
});

let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${msg}`);
  if (!ok) failures++;
};
async function outcome(timeout = 90_000) {
  const ok = page.getByTestId("tx-success").first();
  const bad = page.getByTestId("tx-error").first();
  await Promise.race([ok.waitFor({ timeout }), bad.waitFor({ timeout })]).catch(() => {});
  if (await ok.isVisible().catch(() => false)) return { ok: true, text: await ok.innerText() };
  return { ok: false, text: (await bad.innerText().catch(() => "no result shown")).slice(0, 300) };
}

await page.goto(SITE + "/markets", { waitUntil: "networkidle" });
let addr = process.argv[2];
if (!addr) {
  await page.waitForTimeout(4000);
  const href = await page.locator('a[href^="/markets/"]').first().getAttribute("href");
  addr = href.split("/").pop();
}
await page.goto(`${SITE}/markets/${addr}`, { waitUntil: "networkidle" });
await page.waitForTimeout(3000);
const submitLabel = (await page.getByTestId("trade-submit").innerText()).trim();
check(!/Connect wallet/i.test(submitLabel), `wallet connected (button says "${submitLabel}")`);

// buy
await page.getByTestId("trade-amount").fill(AMOUNT);
await page.waitForFunction(() => /\$/.test(document.querySelector('[data-testid="trade-premium"]')?.textContent ?? ""), null, { timeout: 20_000 }).catch(() => {});
console.log("quote:", (await page.getByTestId("trade-premium").innerText()).trim());
await page.getByTestId("trade-submit").click();
const buy = await outcome();
check(buy.ok, `buy $${AMOUNT} cover: ${buy.text.replace(/\s+/g, " ")}`);

// sell half back
if (buy.ok) {
  await page.getByTestId("trade-sell").click();
  await page.waitForTimeout(2500);
  await page.getByTestId("trade-amount").fill(String(Number(AMOUNT) / 2));
  await page.getByTestId("trade-submit").click();
  const sell = await outcome();
  check(sell.ok, `sell half: ${sell.text.replace(/\s+/g, " ")}`);
}
// underwrite: deposit then withdraw the shares just received
await page.goto(`${SITE}/underwrite`, { waitUntil: "networkidle" });
await page.waitForTimeout(3000);
if (await page.getByTestId("vault-amount").isVisible().catch(() => false)) {
  await page.getByTestId("vault-amount").fill("5");
  await page.getByTestId("vault-submit").click();
  const dep = await outcome();
  check(dep.ok, `vault deposit 5: ${dep.text.replace(/\s+/g, " ")}`);
  if (dep.ok) {
    await page.getByTestId("vault-withdraw").click();
    await page.waitForTimeout(2500);
    await page.getByTestId("vault-amount").fill("5");
    await page.getByTestId("vault-submit").click();
    const wd = await outcome();
    check(wd.ok, `vault withdraw 5 shares: ${wd.text.replace(/\s+/g, " ")}`);
  }
} else console.log("SKIP underwrite: vault form not available (vault may be Live)");
console.log("chains passed to wallet:", JSON.stringify(seen.signChains));
if (seen.errors.length) console.log("console:\n  " + seen.errors.slice(-6).join("\n  "));
await page.screenshot({ path: process.env.SHOT ?? "e2e-wallet.png" });
await browser.close();
process.exit(failures ? 1 : 0);
