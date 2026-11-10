// PX03 captures: How it works as a scroll film. Five chapter frames, the page top at 1440 and 390,
// and a screen recording of one full scroll down and back up.
// Usage: node scripts/story-capture.mjs <outDir> [baseUrl]
// Expects `next start` running with NEXT_PUBLIC_DATA=mock. `?gl=force` lets a software GPU render
// the scene (and skips the watchdog); `story_c=<0..4>` holds the film at one chapter.
import { chromium } from "@playwright/test";
import { mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2] ?? "screenshots";
const base = process.argv[3] ?? "http://localhost:3100";
mkdirSync(out, { recursive: true });

/** Scroll so chapter i sits on the reading line (the viewport middle, or under the phone stage). */
async function centre(page, i) {
  await page.evaluate((i) => {
    const li = document.querySelector(`[data-testid=scroll-story] [data-step="${i}"]`);
    const r = li.getBoundingClientRect();
    const laptop = innerWidth >= 900;
    const top = laptop ? 0 : document.querySelector(".site-header").offsetHeight;
    const stageBottom = top + 0.46 * innerHeight;
    const focus = laptop ? innerHeight / 2 : stageBottom + (innerHeight - stageBottom) / 2;
    scrollBy(0, r.top + r.height / 2 - focus);
  }, i);
}

async function open(browser, [width, height], query, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, ...opts });
  const page = await ctx.newPage();
  await page.goto(`${base}/how-it-works?gl=force${query}`);
  await page.locator("[data-story-gl=on]").waitFor({ timeout: 40_000 });
  return { ctx, page };
}

const browser = await chromium.launch();

for (let i = 0; i < 5; i++) {
  const { ctx, page } = await open(browser, [1440, 900], `&story_c=${i}`);
  await centre(page, i);
  await page.waitForTimeout(1200);
  const file = join(out, `how-it-works-${i + 1}.png`);
  await page.screenshot({ path: file });
  console.log(file);
  await ctx.close();
}

for (const [name, vp] of [["how-it-works", [1440, 900]], ["how-it-works-390", [390, 844]]]) {
  const { ctx, page } = await open(browser, vp, "");
  await page.waitForTimeout(1500);
  const file = join(out, `${name}.png`);
  await page.screenshot({ path: file });
  console.log(file);
  await ctx.close();
}

// One full scroll with a mouse wheel, down and back up.
{
  const size = { width: 1280, height: 800 };
  const ctx = await browser.newContext({ viewport: size, recordVideo: { dir: out, size } });
  const page = await ctx.newPage();
  await page.goto(`${base}/how-it-works?gl=force`);
  await page.locator("[data-story-gl=on]").waitFor({ timeout: 40_000 });
  await page.waitForTimeout(800);
  await page.mouse.move(640, 400);
  const maxY = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  while ((await page.evaluate(() => scrollY)) < maxY - 1) {
    await page.mouse.wheel(0, 100);
    await page.waitForTimeout(90);
  }
  await page.waitForTimeout(800);
  while ((await page.evaluate(() => scrollY)) > 0) {
    await page.mouse.wheel(0, -200);
    await page.waitForTimeout(90);
  }
  await page.waitForTimeout(800);
  const video = page.video();
  await ctx.close();
  const file = join(out, "how-it-works-scroll.webm");
  renameSync(await video.path(), file);
  console.log(file);
}
await browser.close();
