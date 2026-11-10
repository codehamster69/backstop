// PX02 captures: the Protect hero with the GL scene, and the SVG beside it for the stop-rule check.
// Usage: node scripts/hero-capture.mjs <outDir> [baseUrl]
// Expects `next start` running with NEXT_PUBLIC_DATA=mock. `?gl=force` lets a software GPU render
// (and skips the watchdog); `hero_t` holds the scene at one moment.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2] ?? "screenshots";
const base = process.argv[3] ?? "http://localhost:3100";
mkdirSync(out, { recursive: true });

const SHOTS = [
  // name, viewport, query, connected, fullPage
  ["protect", [1440, 900], "gl=force&hero_t=6000", false, true],
  ["protect-390", [390, 844], "gl=force&hero_t=6000", false, true],
  ["protect-connected", [1440, 900], "gl=force&hero_t=6000", true, true],
  ["protect-connected-390", [390, 844], "gl=force&hero_t=6000", true, true],
  ["hero-touch", [1440, 900], "gl=force&hero_t=3650", false, false],
  ["hero-touch-390", [390, 844], "gl=force&hero_t=3650", false, false],
  ["hero-gl-1440", [1440, 900], "gl=force&hero_t=3900", false, false],
  ["hero-svg-1440", [1440, 900], "gl=off", false, false, 3900],
  ["hero-gl-390", [390, 844], "gl=force&hero_t=3900", false, false],
  ["hero-svg-390", [390, 844], "gl=off", false, false, 3900],
];

const browser = await chromium.launch();
for (const [name, [width, height], query, connected, fullPage, svgT] of SHOTS) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 });
  await ctx.addInitScript((c) => {
    if (sessionStorage.getItem("cap-init")) return;
    sessionStorage.setItem("cap-init", "1");
    localStorage.clear();
    if (c) localStorage.setItem("backstop-demo-connected", "1");
  }, connected);
  const page = await ctx.newPage();
  await page.goto(`${base}/?${query}`);
  await page.waitForLoadState("networkidle");
  if (query.includes("gl=force")) await page.locator("[data-hero-mode=gl]").waitFor({ timeout: 30_000 });
  if (connected) await page.getByTestId("position-card").first().waitFor();
  if (svgT !== undefined) {
    // the SVG loop starts 900ms after mount; catch it at the same moment as the GL frame
    await page.waitForFunction(
      (t) => {
        const el = document.querySelector("[data-catch-mode=loop] [data-testid=catch-payout]");
        const v = Number(el?.textContent?.replace(/[$,]/g, ""));
        return v > 280 && v < 400; // about t = 3900

      },
      svgT,
      { timeout: 20_000, polling: "raf" },
    );
  } else {
    await page.waitForTimeout(900);
  }
  const file = join(out, `${name}.png`);
  await page.screenshot({ path: file, fullPage });
  console.log(file);
  await ctx.close();
}
await browser.close();
