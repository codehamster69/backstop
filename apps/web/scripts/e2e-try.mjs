// Fresh-wallet trial flow in a real browser: landing page -> Try -> get test funds -> pick a line -> buy cover -> Portfolio.
// Generates a throwaway keypair (nothing to fund, nothing committed), records a video and prints the elapsed time.
//   SITE=http://localhost:3111 node scripts/e2e-try.mjs        (CHAINS and PICK=demo|daily optional)
// Pass: the whole thing, from first page load to "Cover bought", takes under 120 s. Video: VIDEO_DIR (default ./captures/try-flow).
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const { Keypair, Transaction, VersionedTransaction } = require("@solana/web3.js");

const SITE = process.env.SITE ?? "https://backstop.hokora.xyz";
const CHAINS = (process.env.CHAINS ?? "solana:mainnet").split(",");
const VIDEO_DIR = process.env.VIDEO_DIR ?? "captures/try-flow";
const kp = Keypair.generate();
console.log("fresh wallet", kp.publicKey.toBase58());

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
const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, recordVideo: { dir: VIDEO_DIR, size: { width: 1100, height: 900 } } });
await ctx.exposeFunction("__sign", (bytes) => {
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
await ctx.addInitScript(shim, [kp.publicKey.toBase58(), Array.from(kp.publicKey.toBytes()), CHAINS, false]);
const page = await ctx.newPage();
let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${msg}`);
  if (!ok) failures++;
};

const t0 = Date.now();
await page.goto(SITE + "/", { waitUntil: "domcontentloaded" });
await page.waitForTimeout(1500);
await page.locator('header a[href="/try"]').first().click();
await page.getByTestId("try-page").waitFor({ timeout: 30_000 });
check(true, "reached /try from the header");

// Step 1: funds
await page.getByTestId("try-claim").click({ timeout: 30_000 });
await page.getByTestId("try-funded").waitFor({ timeout: 90_000 });
check(true, `funded: ${(await page.getByTestId("try-funded").innerText()).replace(/\s+/g, " ")}`);

// Step 2: line
if (process.env.PICK) await page.getByTestId(`try-pick-${process.env.PICK}`).click();
await page.waitForFunction(() => /Pay \$/.test(document.querySelector('[data-testid="try-quote"]')?.textContent ?? ""), null, { timeout: 30_000 });
console.log("quote:", (await page.getByTestId("try-quote").innerText()).replace(/\s+/g, " "));

// Step 3: buy
await page.getByTestId("try-buy").click();
const ok = page.getByTestId("tx-success").first();
const bad = page.getByTestId("tx-error").first();
await Promise.race([ok.waitFor({ timeout: 90_000 }), bad.waitFor({ timeout: 90_000 })]).catch(() => {});
const bought = await ok.isVisible().catch(() => false);
const secs = Math.round((Date.now() - t0) / 1000);
check(bought, `cover bought ${bought ? "" : (await bad.innerText().catch(() => "no result")).slice(0, 200)}`);
check(secs < 120, `landing page to bought cover in ${secs}s (limit 120s)`);
await page.getByTestId("try-next").waitFor({ timeout: 5000 }).catch(() => {});
await page.waitForTimeout(1500);
await page.screenshot({ path: process.env.SHOT ?? "try-flow.png", fullPage: true });

if (bought) {
  await page.getByRole("link", { name: "Open Portfolio" }).click();
  await page.waitForTimeout(6000);
  check(/SOL touches/.test(await page.locator("main, body").first().innerText()), "the new cover shows in Portfolio");
  await page.waitForTimeout(1500);
}
await ctx.close();
await browser.close();
process.exit(failures ? 1 : 0);
