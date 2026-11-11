// PX05 accessibility checks on the two GL routes (mock build, `?gl=force` so the scene draws here).
// Usage: node scripts/a11y.mjs [baseUrl] [outDir]
//  - canvases: hidden from assistive tech, not focusable, and the page still names the picture (the SVG poster)
//  - contrast of every text element over the scene, against the brightest pixel behind it, at the brightest moments
//  - focus rings over the scene (screenshot of the focused Replay button)
//  - keyboard scrolling through the film (Space / PageDown reach the last chapter)
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const base = process.argv[2] ?? "http://localhost:3100";
const out = process.argv[3] ?? "a11y";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const report = {};

const lum = ([r, g, b]) => {
  const f = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** Text elements over the scene: their colour and box. */
const textOver = (page, sel) =>
  page.evaluate((sel) => {
    const root = document.querySelector(sel);
    const stage = root.getBoundingClientRect();
    const out = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set();
    while (walker.nextNode()) {
      const n = walker.currentNode;
      if (!n.textContent.trim()) continue;
      const el = n.parentElement;
      if (seen.has(el)) continue;
      seen.add(el);
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || Number(cs.opacity) < 0.05) continue;
      let o = 1;
      for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
      if (o < 0.5) continue; // fading labels are decoration at that moment
      if (el.closest("header, nav, [data-testid=position-card]")) continue;
      const m = cs.color.match(/[\d.]+/g).map(Number);
      // the glyph runs themselves (one rect per line), not the element's box: markers and padding are not text
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) {
        if (r.width < 2 || r.bottom < stage.top || r.top > stage.bottom || r.top < 0 || r.bottom > innerHeight) continue;
        out.push({ text: n.textContent.trim().slice(0, 40), color: m.slice(0, 3), box: [r.left, r.top, r.width, r.height], size: parseFloat(cs.fontSize), weight: cs.fontWeight });
      }
    }
    return out;
  }, sel);

async function contrast(path, ready, moments) {
  const rows = [];
  for (const q of moments) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`${base}${path}?gl=force&${q}`);
    await page.locator(ready).waitFor({ timeout: 40_000 });
    const c = /story_c=(\d)/.exec(q);
    if (c) {
      // put that chapter's copy on the reading line, as a reader would see it
      await page.evaluate((i) => {
        const li = document.querySelector(`[data-testid=scroll-story] [data-step="${i}"]`).getBoundingClientRect();
        scrollBy(0, li.top + li.height / 2 - innerHeight / 2);
      }, Number(c[1]));
    }
    await page.waitForTimeout(1200);
    const texts = await textOver(page, ready);
    // background without any text: hide text, keep the scene
    await page.addStyleTag({ content: "* { color: transparent !important; text-shadow: none !important; } svg text { fill: transparent !important; }" });
    await page.waitForTimeout(200);
    const png = await page.screenshot();
    // brightest background pixel under each text box, read back in the page from the screenshot
    const brightest = await page.evaluate(
      async ({ src, boxes }) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = document.createElement("canvas");
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext("2d");
        g.drawImage(img, 0, 0);
        const L = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
        return boxes.map(([x, y, w, h]) => {
          const d = g.getImageData(Math.max(0, x | 0), Math.max(0, y | 0), Math.max(1, w | 0), Math.max(1, h | 0)).data;
          let best = -1;
          let px = null;
          for (let i = 0; i < d.length; i += 4) {
            const l = 0.2126 * L(d[i]) + 0.7152 * L(d[i + 1]) + 0.0722 * L(d[i + 2]);
            if (l > best) {
              best = l;
              px = [d[i], d[i + 1], d[i + 2]];
            }
          }
          return px;
        });
      },
      { src: `data:image/png;base64,${png.toString("base64")}`, boxes: texts.map((t) => t.box) },
    );
    texts.forEach((t, i) => {
      const worst = brightest[i];
      const cr = worst ? +ratio(t.color, worst).toFixed(2) : null;
      const large = t.size >= 24 || (t.size >= 18.66 && Number(t.weight) >= 700);
      rows.push({ moment: q, text: t.text, size: t.size, ratio: cr, background: worst, needs: large ? 3 : 4.5, pass: cr === null ? null : cr >= (large ? 3 : 4.5) });
    });
    await page.close();
  }
  return rows;
}

// canvases
for (const [path, ready] of [
  ["/", "[data-hero-mode=gl]"],
  ["/how-it-works", "[data-story-gl=on]"],
]) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${base}${path}?gl=force`);
  await page.locator(ready).waitFor({ timeout: 40_000 });
  await page.waitForTimeout(800);
  const canv = await page.evaluate(() =>
    [...document.querySelectorAll("canvas")].map((c) => ({ ariaHidden: c.getAttribute("aria-hidden"), tabIndex: c.tabIndex, focusable: c.matches(":is([tabindex]:not([tabindex='-1']))") })),
  );
  const named = await page.evaluate(() => [...document.querySelectorAll("[role=img][aria-label]")].map((n) => n.getAttribute("aria-label").slice(0, 80)));
  // tab through the page: the canvas never takes focus; record what does over the scene
  const tabbed = [];
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press("Tab");
    tabbed.push(await page.evaluate(() => `${document.activeElement.tagName.toLowerCase()}:${(document.activeElement.textContent || "").trim().slice(0, 24)}`));
  }
  const replay = page.getByRole("button", { name: /replay/i }).first();
  let focusShot = null;
  if (await replay.isVisible().catch(() => false)) {
    await replay.focus();
    await page.waitForTimeout(200);
    focusShot = join(out, `focus-replay${path === "/" ? "" : "-story"}.png`);
    const b = await replay.boundingBox();
    await page.screenshot({ path: focusShot, clip: { x: b.x - 40, y: b.y - 30, width: b.width + 80, height: b.height + 60 } });
  }
  report[path] = { canvases: canv, namedPictures: named, tabOrder: tabbed, canvasFocused: tabbed.some((t) => t.startsWith("canvas")), focusShot };
  await page.close();
}

report.contrastHero = await contrast("/", "[data-hero-mode=gl]", ["hero_t=3650", "hero_t=3900", "hero_t=6000"]);
report.contrastFilm = await contrast("/how-it-works", "[data-story-gl=on]", ["story_c=0", "story_c=1", "story_c=2", "story_c=3", "story_c=4"]);

// keyboard scroll through the film
{
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${base}/how-it-works?gl=force`);
  await page.locator("[data-story-gl=on]").waitFor({ timeout: 40_000 });
  await page.locator("body").click({ position: { x: 5, y: 300 } });
  const ys = [];
  for (let i = 0; i < 16; i++) {
    await page.keyboard.press("PageDown");
    await page.waitForTimeout(250);
    ys.push(await page.evaluate(() => Math.round(scrollY)));
  }
  const last = await page.evaluate(() => {
    const li = document.querySelector("[data-testid=scroll-story] [data-step='4']").getBoundingClientRect();
    return li.top < innerHeight;
  });
  report.keyboardScroll = { scrollYs: ys, reachedLastChapter: last, maxScroll: await page.evaluate(() => document.documentElement.scrollHeight - innerHeight) };
  await page.close();
}

await browser.close();
const fails = [...report.contrastHero, ...report.contrastFilm].filter((r) => r.pass === false);
console.log(JSON.stringify({ ...report, contrastFailures: fails }, null, 2));
