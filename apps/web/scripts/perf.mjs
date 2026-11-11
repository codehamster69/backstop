// PX05 performance and robustness checks for the two GL routes, against a production build.
// Usage: node scripts/perf.mjs [baseUrl] [--trace=<dir>]
// Expects `next start` running (mock data). Prints one JSON report.
//
// What it measures, per route (`/` and `/how-it-works`):
//  - LCP element and time, and CLS, with the scene (`?gl=force`) and with the fallback (`?gl=off`).
//  - Draw calls and triangles per frame, and the canvas pixel ratio, counted at the WebGL API.
//  - 4x CPU throttle (CDP Emulation.setCPUThrottlingRate) with the watchdog ON: the software GPU is
//    made to look like a hardware one, so this is "a slow device" as far as the page can tell.
//  - Forced context loss (WEBGL_lose_context): recovers or shows the SVG, never a blank box.
//  - Navigate away and back: live WebGL buffers, textures and programs return to zero after dispose.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const base = args.find((a) => !a.startsWith("--")) ?? "http://localhost:3100";
const traceDir = args.find((a) => a.startsWith("--trace="))?.slice(8);
/** --only=lcp,throttle,context,background,leak runs just those sections. */
const only = args.find((a) => a.startsWith("--only="))?.slice(7).split(",");
const run = (name) => !only || only.includes(name);
if (traceDir) mkdirSync(traceDir, { recursive: true });

/** Counts GL resources and draws, and records LCP and CLS, in every page. */
function probe({ spoofGpu }) {
  const w = window;
  w.__perf = { lcp: [], cls: 0, shifts: [], live: { buffer: 0, texture: 0, program: 0, vao: 0 }, frames: [], contexts: 0 };
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) {
      const el = e.element;
      w.__perf.lcp.push({
        t: Math.round(e.startTime),
        size: e.size,
        tag: el ? el.tagName.toLowerCase() : null,
        text: el && el.textContent ? el.textContent.trim().slice(0, 60) : null,
        url: e.url || null,
      });
    }
  }).observe({ type: "largest-contentful-paint", buffered: true });
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) {
      if (e.hadRecentInput) continue;
      w.__perf.cls += e.value;
      w.__perf.shifts.push({ v: e.value, nodes: (e.sources || []).map((s) => (s.node && s.node.nodeName) || "?") });
    }
  }).observe({ type: "layout-shift", buffered: true });

  const P = WebGL2RenderingContext.prototype;
  const live = w.__perf.live;
  const wrap = (name, fn) => {
    const orig = P[name];
    P[name] = function (...a) {
      const r = orig.apply(this, a);
      fn(r, a, this);
      return r;
    };
  };
  wrap("createBuffer", () => live.buffer++);
  wrap("deleteBuffer", (_, a) => a[0] && live.buffer--);
  wrap("createTexture", () => live.texture++);
  wrap("deleteTexture", (_, a) => a[0] && live.texture--);
  wrap("createProgram", () => live.program++);
  wrap("deleteProgram", (_, a) => a[0] && live.program--);
  wrap("createVertexArray", () => live.vao++);
  wrap("deleteVertexArray", (_, a) => a[0] && live.vao--);
  // per frame draw calls and triangles (indexed and not), per context
  let cur = { calls: 0, tris: 0 };
  const TRI = 4;
  const count = (mode, n) => {
    cur.calls++;
    if (mode === TRI) cur.tris += n / 3;
    else if (mode === 5) cur.tris += Math.max(0, n - 2);
  };
  wrap("drawElements", (_, a) => count(a[0], a[1]));
  wrap("drawArrays", (_, a) => count(a[0], a[2]));
  wrap("drawElementsInstanced", (_, a) => count(a[0], a[1] * a[4]));
  wrap("drawArraysInstanced", (_, a) => count(a[0], a[2] * a[3]));
  // one entry per render: three clears the frame before drawing it
  const clear = P.clear;
  P.clear = function (...a) {
    if (cur.calls) w.__perf.frames.push(cur);
    cur = { calls: 0, tris: 0 };
    return clear.apply(this, a);
  };
  const loop = () => {
    if (cur.calls) w.__perf.frames.push(cur);
    if (w.__perf.frames.length > 3000) w.__perf.frames.shift();
    cur = { calls: 0, tris: 0 };
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);

  // when the hero / film changes mode, in page time (exact under CPU throttling)
  w.__perf.modes = [];
  new MutationObserver((ms) => {
    for (const m of ms) {
      const v = m.target.getAttribute(m.attributeName);
      w.__perf.modes.push({ t: Math.round(performance.now()), attr: m.attributeName, v });
    }
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-hero-mode", "data-story-gl", "data-story-mode"] });
  // the story swaps the whole element (film <-> static), so also watch for a new mode on a new node
  // (cheap: only looks at added elements, the film writes text every frame)
  new MutationObserver((ms) => {
    for (const m of ms)
      for (const n of m.addedNodes) {
        const v = n.nodeType === 1 && n.getAttribute("data-story-mode");
        if (v) w.__perf.modes.push({ t: Math.round(performance.now()), attr: "data-story-mode", v });
      }
  }).observe(document, { subtree: true, childList: true });

  if (spoofGpu) {
    // Make the software GPU pass the hardware check, so the watchdog (not the preflight) decides.
    const gc = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, opts) {
      if (opts && opts.failIfMajorPerformanceCaveat) opts = { ...opts, failIfMajorPerformanceCaveat: false };
      return gc.call(this, type, opts);
    };
    const gp = P.getParameter;
    P.getParameter = function (p) {
      const v = gp.call(this, p);
      return typeof v === "string" && /swiftshader/i.test(v) ? "ANGLE (Slow Laptop GPU)" : v;
    };
  }
}

const browser = await chromium.launch();
const report = {};

/** The throttle test runs without the GL counters (wrapping every WebGL call is itself a load at 4x). */
function light() {
  const w = window;
  w.__perf = { modes: [], frames: [] };
  const stamp = (attr, v) => w.__perf.modes.push({ t: Math.round(performance.now()), attr, v });
  // the scene shown: an attribute flip; the switch back: the runtime's own console line
  new MutationObserver((ms) => {
    for (const m of ms) stamp(m.attributeName, m.target.getAttribute(m.attributeName));
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-hero-mode", "data-story-gl"] });
  const info = console.info;
  console.info = function (...a) {
    if (/GL dropped/.test(String(a[0]))) stamp("watchdog", "fallback");
    if (/GL kept/.test(String(a[0]))) stamp("watchdog", "kept");
    return info.apply(this, a);
  };
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, opts) {
    if (opts && opts.failIfMajorPerformanceCaveat) opts = { ...opts, failIfMajorPerformanceCaveat: false };
    return gc.call(this, type, opts);
  };
  const P = WebGL2RenderingContext.prototype;
  const gp = P.getParameter;
  P.getParameter = function (p) {
    const v = gp.call(this, p);
    return typeof v === "string" && /swiftshader/i.test(v) ? "ANGLE (Slow Laptop GPU)" : v;
  };
}

async function open(path, { spoofGpu = false, throttle = 1, viewport = [1440, 900], dpr = 1, trace, lightProbe = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: viewport[0], height: viewport[1] }, deviceScaleFactor: dpr });
  await ctx.addInitScript(lightProbe ? light : probe, { spoofGpu });
  const page = await ctx.newPage();
  const logs = [];
  page.on("console", (m) => logs.push(m.text()));
  page.on("pageerror", (e) => logs.push(`[pageerror] ${e.message}`));
  const cdp = await ctx.newCDPSession(page);
  if (throttle > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
  if (trace) await browser.startTracing(page, { path: trace, screenshots: true });
  const t0 = Date.now();
  await page.goto(base + path, { waitUntil: "load" });
  return { ctx, page, logs, cdp, t0 };
}

const perf = (page) => page.evaluate(() => window.__perf);
const stats = (frames) => {
  const f = frames;
  if (!f.length) return null;
  return { frames: f.length, maxCalls: Math.max(...f.map((x) => x.calls)), maxTriangles: Math.round(Math.max(...f.map((x) => x.tris))) };
};
const pixelRatio = (page) =>
  page.evaluate(() => {
    const c = [...document.querySelectorAll("canvas")].find((n) => n.clientWidth > 0);
    return c ? { canvas: c.width, css: c.clientWidth, ratio: +(c.width / c.clientWidth).toFixed(2) } : null;
  });
/** True when the hero or film shows something: the GL canvas faded in, or the SVG poster visible. */
const notBlank = (page) =>
  page.evaluate(() => {
    const vis = (el) => !!el && getComputedStyle(el).opacity !== "0" && el.getBoundingClientRect().height > 0;
    const svg = [...document.querySelectorAll("svg")].some((s) => s.getBoundingClientRect().height > 150 && vis(s.closest("div")) && Number(getComputedStyle(s.parentElement.parentElement).opacity) > 0.5);
    const hero = document.querySelector("[data-hero-mode]")?.getAttribute("data-hero-mode");
    const story = document.querySelector("[data-story-mode]")?.getAttribute("data-story-mode");
    const storyGl = document.querySelector("[data-story-gl]")?.getAttribute("data-story-gl");
    return { svgVisible: svg, hero, heroReason: document.querySelector("[data-hero-reason]")?.getAttribute("data-hero-reason") ?? null, story, storyGl };
  });

const ROUTES = [
  { path: "/", ready: "[data-hero-mode=gl]" },
  { path: "/how-it-works", ready: "[data-story-gl=on]" },
];

const routeArg = args.find((a) => a.startsWith("--routes="))?.slice(9).split(",");
for (const r of ROUTES) {
  if (routeArg && !routeArg.includes(r.path)) continue;
  const R = (report[r.path] = {});

  // 1. LCP and CLS, scene and fallback, after scrolling nothing (what a judge sees first).
  if (run("lcp")) for (const [label, q] of [
    ["scene", "?gl=force"],
    ["fallback", "?gl=off"],
  ]) {
    const { ctx, page } = await open(r.path + q, {
      trace: traceDir && label === "scene" ? join(traceDir, `trace${r.path === "/" ? "-protect" : "-how-it-works"}.json`) : undefined,
    });
    if (label === "scene") await page.locator(r.ready).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(3500);
    if (label === "scene" && r.path === "/how-it-works") {
      // through all five chapters, so every object of the film has been drawn
      const h = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y < h; y += 120) {
        await page.mouse.wheel(0, 120);
        await page.waitForTimeout(60);
      }
    }
    if (traceDir && label === "scene") await browser.stopTracing();
    const p = await perf(page);
    R[label] = { lcp: p.lcp.at(-1), lcpCandidates: p.lcp.length, cls: +p.cls.toFixed(4), shifts: p.shifts };
    if (label === "scene") {
      R.scene.limits = { ...stats(p.frames), pixelRatio: await pixelRatio(page) };
    }
    await ctx.close();
  }
  // pixel ratio on a 2x laptop and a 3x phone (the caps: 2 above 760px wide, 1.5 below)
  if (run("lcp")) for (const [vp, dpr] of [
    [[1440, 900], 2],
    [[390, 844], 3],
  ]) {
    const { ctx, page } = await open(r.path + "?gl=force", { viewport: vp, dpr });
    await page.locator(r.ready).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(800);
    (R.pixelRatioCaps ??= []).push({ viewport: vp.join("x"), dpr, ...(await pixelRatio(page)) });
    await ctx.close();
  }

  // 2. 4x CPU throttle with the watchdog on, on a 1x and a 2x screen.
  if (run("throttle")) for (const dpr of [1, 2]) {
    const { ctx, page, logs } = await open(r.path, { spoofGpu: true, throttle: 4, dpr, lightProbe: true });
    for (let i = 0; i < 25; i++) {
      await page.waitForTimeout(1000);
      if (await page.evaluate(() => window.__perf.modes.some((m) => m.attr === "watchdog"))) break;
    }
    await page.waitForTimeout(300);
    const modes = (await perf(page)).modes;
    const start = modes.find((m) => (m.attr === "data-hero-mode" && m.v === "gl") || (m.attr === "data-story-gl" && m.v === "on"));
    const verdict = modes.find((m) => m.attr === "watchdog");
    const back = verdict?.v === "fallback" ? verdict : null;
    (R.throttle4x ??= []).push({
      dpr,
      result: back ? "switched to the SVG" : verdict ? "kept GL" : "undecided after 25 s",
      glStartedAt_ms: start?.t ?? null,
      svgAt_ms: back?.t ?? null,
      secondsFromSceneStartToSvg: start && back ? +((back.t - start.t) / 1000).toFixed(2) : null,
      logs: logs.filter((l) => /\[(hero|story|pageerror)\]/.test(l)),
    });
    await ctx.close();
  }

  // 3. Context loss: the page restores or falls back to the SVG.
  if (run("context")) {
    const { ctx, page, logs } = await open(r.path + "?gl=force");
    await page.locator(r.ready).waitFor({ timeout: 30_000 });
    if (r.path === "/how-it-works") await page.mouse.wheel(0, 900);
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      const c = [...document.querySelectorAll("canvas")].find((n) => n.clientWidth > 0);
      const gl = c.getContext("webgl2");
      gl.getExtension("WEBGL_lose_context").loseContext();
    });
    await page.waitForTimeout(4000);
    R.contextLost = { after4s: await notBlank(page), logs: logs.filter((l) => /\[(hero|story)\]/.test(l)) };
    await ctx.close();
  }

  // 5. Background the tab for a minute (frozen, then hidden), and resize 1440 -> 390 -> 1440.
  if (run("background")) {
    const { ctx, page, cdp } = await open(r.path + "?gl=force");
    await page.locator(r.ready).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(800);
    const framesBefore = (await perf(page)).frames.length;
    await cdp.send("Page.setWebLifecycleState", { state: "frozen" });
    await page.waitForTimeout(60_000);
    await cdp.send("Page.setWebLifecycleState", { state: "active" });
    await page.waitForTimeout(1500);
    const p1 = await perf(page);
    const afterTab = { framesBefore, framesAfter: p1.frames.length, ...(await notBlank(page)) };
    const sizes = [];
    for (const [w, h] of [
      [390, 844],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(1500);
      sizes.push({ viewport: `${w}x${h}`, ...(await pixelRatio(page)), ...(await notBlank(page)), sideScroll: await page.evaluate(() => document.documentElement.scrollWidth > innerWidth) });
    }
    R.backgroundAndResize = { afterOneMinuteFrozen: afterTab, resize: sizes };
    await ctx.close();
  }

  // 4. Navigate away mid-animation and back: GL resources go back to zero.
  if (run("leak")) {
    const { ctx, page } = await open(r.path + "?gl=force");
    await page.locator(r.ready).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1200);
    const during = (await perf(page)).live;
    await page.getByRole("link", { name: "Markets", exact: true }).first().click();
    await page.waitForURL("**/markets");
    await page.waitForTimeout(1500);
    const away = (await perf(page)).live;
    const canvasesAway = await page.locator("canvas").count();
    await page.goBack();
    await page.locator(r.ready).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1200);
    const back = (await perf(page)).live;
    R.leak = { liveWhileShown: during, liveAfterLeaving: away, canvasesAfterLeaving: canvasesAway, liveAfterReturning: back };
    await ctx.close();
  }
}

await browser.close();
console.log(JSON.stringify(report, null, 2));
