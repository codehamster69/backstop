import { expect, test, type Page } from "@playwright/test";

/** PX03: How it works as a scroll film, and its static fallback. */

const HEADINGS = [
  "The touch rule",
  "Resolved by Pyth, with no human involved",
  "The grace period",
  "Payout comes at expiry",
  "Who takes the other side",
];

const story = (page: Page) => page.getByTestId("scroll-story");
const filmC = (page: Page) => page.evaluate(() => (window as unknown as { __story?: { info(): { c: number } | null } }).__story?.info()?.c ?? NaN);

/** The film's stage is drawn: the canvas is faded in and covers the viewport while the section is pinned. */
async function stageDrawn(page: Page) {
  return page.evaluate(() => {
    const cv = document.querySelector<HTMLCanvasElement>("[data-testid=scroll-story] canvas");
    if (!cv) return false;
    const r = cv.getBoundingClientRect();
    const sec = document.querySelector("[data-testid=scroll-story]")!.getBoundingClientRect();
    const pinned = sec.top <= 0 && sec.bottom >= innerHeight;
    return getComputedStyle(cv).opacity === "1" && (!pinned || (r.top <= 0 && r.bottom >= innerHeight && r.width >= innerWidth - 1));
  });
}

async function openFilm(page: Page) {
  await page.goto("/how-it-works?gl=force");
  await expect(story(page)).toHaveAttribute("data-story-mode", "film");
  await expect(story(page)).toHaveAttribute("data-story-gl", "on", { timeout: 30_000 });
}

test.describe("the film", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a mouse wheel plays it forward and back, the scroll is never trapped and the stage never empty", async ({ page }) => {
    test.setTimeout(90_000);
    await openFilm(page);
    for (const name of HEADINGS) await expect(page.getByRole("heading", { level: 2, name })).toBeAttached();
    await page.mouse.move(720, 450);
    const maxY = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
    let y = await page.evaluate(() => scrollY);
    for (let i = 0; i < 80 && y < maxY - 1; i++) {
      await page.mouse.wheel(0, 240);
      await page.waitForTimeout(150);
      const ny = await page.evaluate(() => scrollY);
      expect(ny, "the wheel never scrolls the page backward").toBeGreaterThanOrEqual(y);
      y = ny;
      expect(await stageDrawn(page)).toBe(true);
    }
    expect(y, "the wheel reaches the bottom of the page").toBeGreaterThanOrEqual(maxY - 1);
    await expect(page.getByRole("heading", { name: "Risks" })).toBeInViewport();
    await expect.poll(() => filmC(page)).toBeGreaterThan(3.95);
    const last = await filmC(page);
    for (let i = 0; i < 60 && (await page.evaluate(() => scrollY)) > 0; i++) {
      await page.mouse.wheel(0, -300);
      await page.waitForTimeout(80);
      expect(await stageDrawn(page)).toBe(true);
    }
    await expect.poll(() => filmC(page)).toBeLessThan(0);
    expect(await filmC(page)).toBeLessThan(last);
  });

  test("Space and Page Down scroll through it", async ({ page }) => {
    test.setTimeout(60_000);
    await openFilm(page);
    await page.locator("main h1").click();
    let y = await page.evaluate(() => scrollY);
    for (const key of ["PageDown", "PageDown", "Space", "PageDown", "Space", "PageDown"]) {
      await page.keyboard.press(key);
      await page.waitForTimeout(400);
      const ny = await page.evaluate(() => scrollY);
      // PX05: at 1280x720 five presses can already reach the bottom of the page; then there is nowhere to go
      const atBottom = await page.evaluate(() => Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight - 1);
      if (!atBottom || ny !== y) expect(ny, key).toBeGreaterThan(y);
      y = ny;
      expect(await stageDrawn(page)).toBe(true);
    }
    for (let i = 0; i < 6; i++) await page.keyboard.press("PageDown");
    await expect(page.getByRole("heading", { name: "Risks" })).toBeInViewport();
  });

  test("each chapter shows its moment", async ({ page }) => {
    await openFilm(page);
    const centre = async (i: number) => {
      await page.evaluate((i) => {
        const li = document.querySelector<HTMLElement>(`[data-testid=scroll-story] [data-step="${i}"]`)!;
        const r = li.getBoundingClientRect();
        scrollBy(0, r.top + r.height / 2 - innerHeight / 2);
      }, i);
      await expect.poll(() => filmC(page)).toBeCloseTo(i, 1);
    };
    await centre(0);
    await expect(page.getByTestId("story-readout")).toContainText("Watching Pyth");
    await centre(1);
    await expect(page.getByTestId("story-proof")).toBeVisible();
    await expect(page.getByTestId("story-proof")).toContainText("SOL/USD $126.00");
    await expect(page.getByTestId("story-readout")).toContainText("Touched. Pays at expiry");
    await centre(3);
    await expect(page.getByTestId("story-readout")).toContainText("Paid at expiry");
    await expect(page.getByTestId("story-readout")).toContainText("$450.00");
    await expect(page.getByRole("status").filter({ hasText: "Covered" })).toBeVisible();
    await centre(4);
    await expect(page.getByRole("status").filter({ hasText: "Covered" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Underwrite", exact: true }).last()).toBeVisible();
    const info = await page.evaluate(() => (window as unknown as { __story: { info(): { calls: number; triangles: number } } }).__story.info());
    expect(info.calls).toBeLessThanOrEqual(12);
    expect(info.triangles).toBeLessThanOrEqual(60_000);
  });

  test("losing the GL context mid-film falls back to the static story on the same chapter", async ({ page }) => {
    test.setTimeout(45_000);
    await openFilm(page);
    await page.evaluate(() => {
      const li = document.querySelector<HTMLElement>(`[data-testid=scroll-story] [data-step="2"]`)!;
      const r = li.getBoundingClientRect();
      scrollBy(0, r.top + r.height / 2 - innerHeight / 2);
    });
    await expect.poll(() => filmC(page)).toBeCloseTo(2, 1);
    await page.evaluate(() => {
      const cv = document.querySelector<HTMLCanvasElement>("[data-testid=scroll-story] canvas")!;
      (cv.getContext("webgl2") as WebGL2RenderingContext).getExtension("WEBGL_lose_context")!.loseContext();
    });
    await expect(story(page)).toHaveAttribute("data-story-mode", "static", { timeout: 10_000 });
    await expect(story(page)).toHaveAttribute("data-story-reason", "context-lost");
    await expect(page.getByRole("heading", { level: 2, name: "The grace period" })).toBeInViewport();
  });
});

test.describe("phone width", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the film keeps its stage on top and does not scroll sideways", async ({ page }) => {
    await openFilm(page);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.getByRole("heading", { level: 2, name: "The grace period" }).scrollIntoViewIfNeeded();
    const stage = await page.locator("[data-testid=scroll-story] canvas").boundingBox();
    expect(stage).toBeTruthy();
    expect(stage!.height).toBeGreaterThan(844 * 0.4);
    expect(stage!.height).toBeLessThan(844 * 0.5);
  });
});

test.describe("fallbacks keep the static story", () => {
  const storyChunk = (url: string) => /\/chunks\/story\.[^/]*\.js$/.test(url);

  test.describe("reduced motion", () => {
    test.use({ reducedMotion: "reduce" });
    test("renders all five chapters with the SVG and never loads the film", async ({ page }) => {
      const loaded: string[] = [];
      page.on("request", (r) => storyChunk(r.url()) && loaded.push(r.url()));
      await page.goto("/how-it-works?gl=force");
      await expect(story(page)).toHaveAttribute("data-story-reason", "reduced-motion");
      for (const name of HEADINGS) await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
      await expect(story(page).locator("[data-catch-mode=controlled]").getByRole("img")).toBeVisible();
      await page.waitForTimeout(1500);
      expect(loaded).toEqual([]);
      await expect(story(page).locator("canvas")).toHaveCount(0);
    });
  });

  test("no WebGL2", async ({ page }) => {
    await page.addInitScript(() => {
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        if (type === "webgl2" || type === "webgl") return null;
        return (orig as (...a: unknown[]) => unknown).call(this, type, ...rest);
      } as typeof orig;
    });
    await page.goto("/how-it-works?gl=force");
    await expect(story(page)).toHaveAttribute("data-story-reason", "no-webgl2");
    await expect(story(page).locator("[data-catch-mode=controlled]")).toBeVisible();
  });

  test("a software GPU without ?gl=force, and ?gl=off", async ({ page }) => {
    await page.goto("/how-it-works");
    await expect(story(page)).toHaveAttribute("data-story-mode", "static");
    await page.goto("/how-it-works?gl=off");
    await expect(story(page)).toHaveAttribute("data-story-reason", "off");
  });

  test("the static story steps the SVG chapter by chapter, 50vh apart", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/how-it-works?gl=off");
    const tops = await page.$$eval("[data-testid=scroll-story] [data-step]", (els) => els.map((e) => e.getBoundingClientRect().height));
    for (const h of tops) expect(h).toBeGreaterThanOrEqual(450 - 1);
    for (const h of tops) expect(h).toBeLessThan(900 * 0.7);
    await page.getByRole("heading", { level: 2, name: "Payout comes at expiry" }).scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 1);
    await expect(story(page).getByTestId("catch-payout")).toHaveText("$450.00");
  });
});
