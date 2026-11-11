// Design walk: screenshots every screen at three viewports, connected and disconnected, with mock data.
// Usage: node scripts/walk.mjs <outDir> [baseUrl] [--only=name1,name2] [--dpr=1] [--reduced] [--gl=force|off] [--no-webgl]
// Expects `next start` running with NEXT_PUBLIC_DATA=mock.
// --gl=force adds `?gl=force` (lets a software GPU draw the scenes); --no-webgl launches Chromium with WebGL disabled.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const out = args.find((a) => !a.startsWith("--")) ?? "walk";
const base = args.filter((a) => !a.startsWith("--"))[1] ?? "http://localhost:3100";
const only = args.find((a) => a.startsWith("--only="))?.slice(7).split(",");
const dpr = Number(args.find((a) => a.startsWith("--dpr="))?.slice(6) ?? 1);
const reduced = args.includes("--reduced");
const glMode = args.find((a) => a.startsWith("--gl="))?.slice(5);
const noWebgl = args.includes("--no-webgl");
mkdirSync(out, { recursive: true });

const VIEWPORTS = [
  { name: "1440", width: 1440, height: 900 },
  { name: "1024", width: 1024, height: 768 },
  { name: "390", width: 390, height: 844 },
];

/** Each screen: path, whether to connect, optional prep(page) after load. */
const SCREENS = [
  { name: "protect", path: "/", connected: false },
  { name: "protect-connected", path: "/", connected: true, prep: (p) => p.getByTestId("position-card").first().waitFor() },
  {
    name: "protect-slip",
    path: "/",
    connected: true,
    prep: async (p) => {
      await p.getByTestId("protect-button").first().click();
      await p.getByTestId("tx-success").first().waitFor();
      await p.waitForTimeout(900);
      await p.getByTestId("tx-success").first().scrollIntoViewIfNeeded();
    },
  },
  { name: "markets", path: "/markets", connected: false },
  { name: "market-active", path: "market:active", connected: true },
  { name: "market-touched", path: "market:touched", connected: false },
  { name: "market-resolved", path: "market:resolved", connected: false },
  { name: "portfolio", path: "/portfolio", connected: true, prep: (p) => p.getByTestId("cover-row").first().waitFor() },
  { name: "portfolio-empty", path: "/portfolio", connected: true, empty: true, prep: (p) => p.getByTestId("portfolio-empty").waitFor() },
  { name: "portfolio-disconnected", path: "/portfolio", connected: false },
  { name: "underwrite", path: "/underwrite", connected: true, prep: (p) => p.getByTestId("epoch-state").waitFor() },
  { name: "underwrite-live", path: "/underwrite", connected: true, live: true, prep: (p) => p.getByTestId("epoch-state").waitFor() },
  { name: "underwrite-disconnected", path: "/underwrite", connected: false },
  { name: "how-it-works", path: "/how-it-works", connected: false },
  { name: "sting", path: "/brand/sting", connected: false, wait: 4500 },
];

const browser = await chromium.launch(noWebgl ? { args: ["--disable-webgl", "--disable-3d-apis"] } : {});
const withGl = (path) => (glMode ? `${path}${path.includes("?") ? "&" : "?"}gl=${glMode}` : path);

async function marketAddress(page, kind) {
  await page.goto(`${base}/markets`);
  // switch the status filter to find the right kind of market
  const filter = kind === "active" ? "Active" : kind === "touched" ? "Touched" : "Resolved";
  await page.getByRole("button", { name: filter, exact: true }).click();
  await page.getByRole("button", { name: "All", exact: true }).first().click();
  const href = await page.getByTestId("market-row").first().locator("a").first().getAttribute("href");
  return href;
}

const cache = {};
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  for (const kind of ["active", "touched", "resolved"]) cache[kind] = await marketAddress(page, kind);
  await ctx.close();
}
for (const vp of VIEWPORTS) {
  for (const s of SCREENS) {
    if (only && !only.includes(s.name)) continue;
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: dpr,
      reducedMotion: reduced ? "reduce" : "no-preference",
    });
    await ctx.addInitScript(
      ({ connected, empty, live }) => {
        if (sessionStorage.getItem("walk-init")) return;
        sessionStorage.setItem("walk-init", "1");
        localStorage.clear();
        if (connected) localStorage.setItem("backstop-demo-connected", "1");
        const DEMO = "kgERWXbLfq6MHcWLd86a5dpmSvM86QhQrQjL2gGPbnD";
        if (empty || live) {
          const st = {
            holdings: empty ? { [DEMO]: {} } : {},
            usdc: empty ? { [DEMO]: 1000 } : {},
            userShares: empty ? { [DEMO]: 0 } : {},
            tvlUsd: 18419.71,
            totalShares: 17810.4,
            vaultState: live ? "live" : "open",
          };
          localStorage.setItem("backstop-mock-v1", JSON.stringify(st));
        }
      },
      { connected: s.connected, empty: !!s.empty, live: !!s.live },
    );
    const page = await ctx.newPage();
    const path = s.path.startsWith("market:") ? cache[s.path.slice(7)] : s.path;
    await page.goto(base + withGl(path));
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(s.wait ?? 1200);
    if (s.prep) await s.prep(page);
    await page.waitForTimeout(400);
    const file = join(out, `${s.name}-${vp.name}.png`);
    await page.screenshot({ path: file, fullPage: true });
    console.log(file);
    await ctx.close();
  }
}
await browser.close();
