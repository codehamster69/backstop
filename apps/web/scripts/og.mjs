// Renders app/opengraph-image.png (1200x630): a frame of the Underwater hero at the touch, with the
// lockup and "Liquidation, covered." on top (scripts/og.html).
// Usage: node scripts/og.mjs [baseUrl]
// Expects `next start` running with NEXT_PUBLIC_DATA=mock (for the scene frame). `?gl=force` lets a
// software GPU draw it; `hero_t=3650` holds the touch. Fraunces cannot be loaded into next/og's
// ImageResponse without fetching a TTF, so the card is a static PNG.
import { chromium } from "@playwright/test";
import { fileURLToPath } from "node:url";

const base = process.argv[2] ?? "http://localhost:3100";
const here = new URL(".", import.meta.url);
const browser = await chromium.launch();

// 1. The scene alone at the touch: copy, header and labels hidden, the canvas clipped out at 2x.
{
  const page = await browser.newPage({ viewport: { width: 1600, height: 840 }, deviceScaleFactor: 2 });
  await page.goto(`${base}/?gl=force&hero_t=3650`);
  await page.locator("[data-hero-mode=gl]").waitFor({ timeout: 40_000 });
  await page.addStyleTag({
    content: `header, .site-header, [data-testid=hero-gl] > :not(canvas), section h1, section p, section ul, section > div:first-child > * { visibility: hidden !important; }
              [data-testid=hero-gl], [data-testid=hero-gl] canvas { visibility: visible !important; }`,
  });
  await page.waitForTimeout(800);
  const canvas = page.locator("[data-testid=hero-gl] canvas");
  await canvas.screenshot({ path: fileURLToPath(new URL("og-scene.png", here)) });
  await page.close();
}

// 2. The card.
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.goto(new URL("og.html", here).href);
await page.evaluate(() => document.fonts.ready);
await page.locator("img.scene").evaluate((img) => (img.complete ? null : new Promise((r) => (img.onload = r))));
await page.screenshot({ path: fileURLToPath(new URL("../app/opengraph-image.png", here)) });
await browser.close();
console.log("wrote app/opengraph-image.png");
