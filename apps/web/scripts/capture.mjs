// PX05: footage for the submission video (WP12). Writes four 1920x1080 webm clips to captures/.
// Usage: node scripts/capture.mjs [outDir=captures] [baseUrl=http://localhost:3100] [--only=hero-loop,...] [--fps=30] [--realtime]
// Expects `next start` running with NEXT_PUBLIC_DATA=mock.
//
// The session's headless Chromium draws WebGL on a software GPU (SwiftShader) at well under 30 fps,
// so a plain Playwright `recordVideo` stutters. By default this records at a fixed time step instead:
// Playwright's clock fakes Date, performance.now, timers and requestAnimationFrame, CSS animations are
// paused and stepped by hand, and every frame is a screenshot, encoded by ffmpeg at a steady frame rate.
// On a machine with a real GPU, `--realtime` uses `recordVideo` directly.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const pos = args.filter((a) => !a.startsWith("--"));
const out = pos[0] ?? "captures";
const base = pos[1] ?? "http://localhost:3100";
const only = args.find((a) => a.startsWith("--only="))?.slice(7).split(",");
const FPS = Number(args.find((a) => a.startsWith("--fps="))?.slice(6) ?? 30);
const realtime = args.includes("--realtime");
const SIZE = { width: 1920, height: 1080 };
const STEP = 1000 / FPS;
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();

/**
 * A recorder: owns a page whose time only moves when `advance` is called.
 * `advance(ms)` steps the clock and every CSS animation by ms, one frame at a time, saving a frame each step.
 */
async function recorder(path, { connected = false } = {}) {
  const ctx = await browser.newContext({
    viewport: SIZE,
    deviceScaleFactor: 1,
    ...(realtime ? { recordVideo: { dir: out, size: SIZE } } : {}),
  });
  await ctx.addInitScript((c) => {
    if (sessionStorage.getItem("cap-init")) return;
    sessionStorage.setItem("cap-init", "1");
    localStorage.clear();
    if (c) localStorage.setItem("backstop-demo-connected", "1");
    // fonts and idle callbacks: the clock does not fake requestIdleCallback; run it on a (fake) timer
    window.requestIdleCallback = (cb) => setTimeout(() => cb({ didTimeout: false, timeRemaining: () => 50 }), 1);
    window.cancelIdleCallback = (id) => clearTimeout(id);
  }, connected);
  const page = await ctx.newPage();
  if (!realtime) await page.clock.install({ time: new Date("2026-11-11T09:00:00Z") });
  const dir = mkdtempSync(join(tmpdir(), "cap-"));
  let n = 0;
  let virtual = 0;

  /** CSS animations and transitions follow the fake clock: pause them, then step their currentTime. */
  const stepCss = (ms) =>
    page.evaluate((ms) => {
      for (const a of document.getAnimations()) {
        if (a.playState === "finished") continue;
        if (!a.__cap) {
          a.__cap = true;
          a.pause();
          continue; // first seen: hold at its start, advance from the next frame
        }
        a.currentTime = (Number(a.currentTime) || 0) + ms;
      }
    }, ms);

  async function frame() {
    if (realtime) return;
    await page.screenshot({ path: join(dir, `${String(n++).padStart(5, "0")}.png`) });
  }
  /** Move time forward by ms, saving frames. */
  async function advance(ms) {
    if (realtime) return page.waitForTimeout(ms);
    const end = virtual + ms;
    while (virtual + STEP <= end + 0.01) {
      await page.clock.runFor(STEP);
      await stepCss(STEP);
      virtual += STEP;
      await frame();
    }
  }
  /** Move time forward without saving frames (page loading, waiting for the scene). */
  async function settle(until, maxMs = 30_000) {
    if (realtime) return page.waitForFunction(until, null, { timeout: maxMs });
    for (let t = 0; t < maxMs; t += 100) {
      if (await page.evaluate(until)) return;
      await page.clock.runFor(100);
      await stepCss(100);
      await page.waitForTimeout(20); // real time for chunks, fonts and GPU uploads
    }
    throw new Error(`timed out waiting for ${until}`);
  }
  /** Close the page and encode the frames (or keep the recorded video). */
  async function finish(name) {
    const file = join(out, `${name}.webm`);
    if (realtime) {
      const video = page.video();
      await ctx.close();
      renameSync(await video.path(), file);
    } else {
      await ctx.close();
      execFileSync("ffmpeg", [
        "-y", "-loglevel", "error", "-framerate", String(FPS), "-i", join(dir, "%05d.png"),
        "-c:v", "libvpx-vp9", "-pix_fmt", "yuv420p", "-b:v", "0", "-crf", "34", "-row-mt", "1", "-deadline", "good", "-cpu-used", "4",
        file,
      ]);
      rmSync(dir, { recursive: true, force: true });
    }
    const mb = statSync(file).size / 1e6;
    console.log(`${file}  ${mb.toFixed(1)} MB  ${realtime ? "realtime" : `${n} frames @ ${FPS} fps`}`);
    return { file, mb };
  }

  await page.goto(base + path, { waitUntil: "domcontentloaded" });
  return { page, advance, settle, finish, frame };
}

/** Smooth wheel-free scroll: scrollTo in small steps, one per frame (native scroll, like a trackpad). */
async function scrollTo(r, y, ms) {
  const from = await r.page.evaluate(() => scrollY);
  const frames = Math.max(1, Math.round(ms / STEP));
  for (let i = 1; i <= frames; i++) {
    const k = i / frames;
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; // ease in-out
    await r.page.evaluate((v) => window.scrollTo(0, v), from + (y - from) * e);
    await r.advance(STEP);
  }
}

const CLIPS = {
  // The Protect hero through one full loop from a fresh load.
  "hero-loop": async () => {
    const r = await recorder("/?gl=force");
    await r.frame();
    await r.settle(() => document.querySelector("[data-hero-mode=gl]") !== null);
    await r.advance(9400 + 1200); // T_LOOP plus a beat
    return r.finish("hero-loop");
  },

  // Connect the demo wallet, move the slider, press Protect position, the slip prints.
  "protect-flow": async () => {
    const r = await recorder("/?gl=force");
    const { page } = r;
    await r.settle(() => document.querySelector("[data-hero-mode=gl]") !== null);
    await r.advance(1500);
    await page.getByTestId("connect-button").click(); // mock mode: connects the demo wallet
    await r.settle(() => document.querySelector("[data-testid=position-card]") !== null);
    await r.advance(300);
    const card = page.getByTestId("position-card").first();
    const top = await card.evaluate((n) => n.getBoundingClientRect().top + scrollY - 96);
    await scrollTo(r, top, 1100);
    await r.advance(500);
    const slider = page.getByTestId("coverage-slider").first();
    const box = await slider.boundingBox();
    const value = Number(await slider.inputValue());
    const min = Number((await slider.getAttribute("min")) ?? 0);
    const max = Number((await slider.getAttribute("max")) ?? 100);
    const xAt = (v) => box.x + ((v - min) / (max - min)) * box.width;
    await page.mouse.move(xAt(value), box.y + box.height / 2);
    await page.mouse.down();
    const target = min + (max - min) * 0.8;
    for (let i = 1; i <= 24; i++) {
      await page.mouse.move(xAt(value + ((target - value) * i) / 24), box.y + box.height / 2);
      await r.advance(STEP);
    }
    await page.mouse.up();
    await r.advance(900);
    await page.getByTestId("protect-button").first().click();
    await r.settle(() => document.querySelector("[data-testid=tx-success]") !== null, 10_000);
    const slip = page.getByTestId("tx-success").first();
    const slipTop = await slip.evaluate((n) => n.getBoundingClientRect().top + scrollY - 200);
    await r.advance(200);
    await scrollTo(r, slipTop, 900);
    await r.advance(2600);
    return r.finish("protect-flow");
  },

  // One steady scroll through the five chapters.
  "how-it-works-film": async () => {
    const r = await recorder("/how-it-works?gl=force");
    const { page } = r;
    await r.settle(() => document.querySelector("[data-story-gl=on]") !== null);
    await r.advance(1200);
    const centres = await page.evaluate(() =>
      [...document.querySelectorAll("[data-testid=scroll-story] [data-step]")].map((li) => {
        const b = li.getBoundingClientRect();
        return b.top + scrollY + b.height / 2 - innerHeight / 2;
      }),
    );
    for (const y of centres) {
      await scrollTo(r, y, 2200);
      await r.advance(900);
    }
    return r.finish("how-it-works-film");
  },

  // Markets arriving, a filter change, ladder hover.
  markets: async () => {
    const r = await recorder("/markets");
    const { page } = r;
    await r.frame();
    await r.settle(() => document.querySelector("[data-testid=market-row]") !== null);
    await r.advance(1800);
    await page.mouse.move(960, 540);
    await page.getByRole("button", { name: "BTC", exact: true }).first().click();
    await r.advance(1400);
    await page.getByRole("button", { name: "SOL", exact: true }).first().click();
    await r.advance(1200);
    const rows = page.getByTestId("ladder-line");
    const count = await rows.count();
    for (let i = 0; i < Math.min(count, 4); i++) {
      const b = await rows.nth(i).boundingBox();
      if (!b) continue;
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 });
      await r.advance(700);
    }
    await r.advance(800);
    return r.finish("markets");
  },
};

const results = [];
for (const [name, fn] of Object.entries(CLIPS)) {
  if (only && !only.includes(name)) continue;
  results.push(await fn());
}
await browser.close();
writeFileSync(join(out, "sizes.json"), JSON.stringify(results.map(({ file, mb }) => ({ file: file.split("/").pop(), mb: +mb.toFixed(2) })), null, 2));
