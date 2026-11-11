// PX05: with live data (devnet, 15s poll), leave each page open and record every animation that
// starts after the page has arrived. Nothing should re-animate when a poll returns the same values;
// a Tick may fire only when its value really changed.
// Usage: node scripts/live-check.mjs [baseUrl] [--minutes=2] [--only=/,/markets]
// Expects `next start` of a NEXT_PUBLIC_DATA=live build.
import { chromium } from "@playwright/test";

const args = process.argv.slice(2);
const base = args.find((a) => !a.startsWith("--")) ?? "http://localhost:3200";
const minutes = Number(args.find((a) => a.startsWith("--minutes="))?.slice(10) ?? 2);
const only = args.find((a) => a.startsWith("--only="))?.slice(7).split(",");
const ARRIVED_MS = 12_000; // first load, arrivals and the hero's GL hand-over are done by then

const PAGES = ["/", "/markets", "/portfolio", "/underwrite", "/how-it-works"];

function watch() {
  const w = window;
  w.__anim = [];
  const seen = new WeakSet();
  const t0 = performance.now();
  const name = (a) => {
    const e = a.effect && a.effect.target;
    const id = e ? `${e.tagName.toLowerCase()}.${String(e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className).split(" ").slice(0, 3).join(".")}` : "?";
    return `${a.animationName || a.transitionProperty || a.constructor.name}@${id}`;
  };
  const text = (a) => {
    const e = a.effect && a.effect.target;
    return e && e.textContent ? e.textContent.trim().slice(0, 40) : "";
  };
  setInterval(() => {
    for (const a of document.getAnimations()) {
      if (seen.has(a)) continue;
      seen.add(a);
      w.__anim.push({ t: Math.round(performance.now() - t0), what: name(a), text: text(a) });
    }
  }, 100);
}

const browser = await chromium.launch();
const report = {};
for (const path of PAGES) {
  if (only && !only.includes(path)) continue;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(watch);
  const page = await ctx.newPage();
  const fetches = [];
  const errors = [];
  page.on("request", (r) => {
    const u = r.url();
    if (r.method() === "POST" || u.includes("/api/prices")) fetches.push({ t: Date.now(), u: u.includes("/api/prices") ? "/api/prices" : new URL(u).host });
  });
  page.on("pageerror", (e) => errors.push(e.message));
  const t0 = Date.now();
  await page.goto(base + path + (path === "/" || path === "/how-it-works" ? "?gl=force" : ""));
  // scroll the page slowly once so every one-time reveal has fired, then back to the top
  await page.waitForTimeout(3000);
  const h = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  for (let y = 0; y <= h; y += 300) {
    await page.evaluate((y) => scrollTo(0, y), y);
    await page.waitForTimeout(150);
  }
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(Math.max(0, ARRIVED_MS - (Date.now() - t0)));
  await page.waitForTimeout(minutes * 60_000);
  const anim = await page.evaluate(() => window.__anim);
  const late = anim.filter((a) => a.t > ARRIVED_MS + 500);
  // the hero and the film animate on purpose (their own clock); count them apart
  const scene = /hero|catch|story|film|Catch/i;
  const pollTimes = fetches.filter((f) => f.u === "/api/prices").map((f) => Math.round((f.t - t0) / 1000));
  report[path] = {
    rpcOrPriceRequests: fetches.length,
    priceRequestsAt_s: pollTimes,
    animationsDuringArrival: anim.length - late.length,
    animationsAfterArrival: late.filter((a) => !scene.test(a.what)).map((a) => `${(a.t / 1000).toFixed(1)}s ${a.what} ${a.text}`),
    sceneAnimationsAfterArrival: late.filter((a) => scene.test(a.what)).length,
    errors,
  };
  console.error(path, JSON.stringify(report[path]).slice(0, 400));
  await ctx.close();
}
await browser.close();
console.log(JSON.stringify(report, null, 2));
