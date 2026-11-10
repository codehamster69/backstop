// Renders scripts/og.html to app/opengraph-image.png (1200x630). Fraunces cannot be
// loaded into next/og's ImageResponse without fetching a TTF, so the card is static.
import { chromium } from "@playwright/test";
import { fileURLToPath } from "node:url";
const here = new URL(".", import.meta.url);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.goto(new URL("og.html", here).href);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: fileURLToPath(new URL("../app/opengraph-image.png", here)) });
await browser.close();
console.log("wrote app/opengraph-image.png");
