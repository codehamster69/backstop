import { expect, test, type Page } from "@playwright/test";

/** PX02: the Underwater hero, its hand-over from the SVG and every fallback. */

const glChunk = (url: string) => /\/chunks\/(underwater|[0-9a-f]{8}\.)[^/]*\.js$/.test(url);

async function heroMode(page: Page) {
  return page.getByTestId("hero").locator("[data-hero-mode]");
}

test("with WebGL the scene fades in over the SVG, and nothing scrolls sideways", async ({ page }) => {
  await page.goto("/?gl=force");
  const stage = await heroMode(page);
  await expect(stage).toHaveAttribute("data-hero-mode", "gl", { timeout: 20_000 });
  await expect(page.getByTestId("hero-gl").locator("canvas")).toBeVisible();
  // the SVG stays in the page as the poster, for assistive tech and as the fallback
  await expect(page.getByTestId("hero").locator("[data-catch-mode=loop]").getByRole("img")).toBeAttached();
  await expect(page.getByTestId("gl-readout")).toContainText(/Watching Pyth|Touched\. Cover pays/);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("the tab row is visible at the bottom of a 1440×900 screen", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?gl=force");
  await expect(await heroMode(page)).toHaveAttribute("data-hero-mode", "gl", { timeout: 20_000 });
  const tab = await page.getByTestId("tab-wallet").boundingBox();
  expect(tab).toBeTruthy();
  expect(tab!.y + tab!.height).toBeLessThanOrEqual(900);
  await page.getByTestId("tab-paste").click();
  await expect(page.getByTestId("paste-input")).toBeVisible();
});

test("the headline is the largest paint and the canvas does not shift the layout", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __lcp: string[]; __cls: number };
    w.__lcp = [];
    w.__cls = 0;
    new PerformanceObserver((l) => l.getEntries().forEach((e) => w.__lcp.push((e as unknown as { element?: Element }).element?.tagName ?? "?"))).observe({
      type: "largest-contentful-paint",
      buffered: true,
    });
    new PerformanceObserver((l) =>
      l.getEntries().forEach((e) => {
        const s = e as unknown as { value: number; hadRecentInput: boolean };
        if (!s.hadRecentInput) w.__cls += s.value;
      }),
    ).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto("/?gl=force");
  await expect(await heroMode(page)).toHaveAttribute("data-hero-mode", "gl", { timeout: 20_000 });
  await page.waitForTimeout(800);
  const { lcp, cls } = await page.evaluate(() => {
    const w = window as unknown as { __lcp: string[]; __cls: number };
    return { lcp: w.__lcp, cls: w.__cls };
  });
  expect(lcp.at(-1)).toBe("H1");
  expect(cls).toBeLessThan(0.01);
});

test.describe("fallbacks keep the SVG Catch", () => {
  test.describe("reduced motion", () => {
    test.use({ reducedMotion: "reduce" });
    test("never loads three.js", async ({ page }) => {
      const loaded: string[] = [];
      page.on("request", (r) => glChunk(r.url()) && loaded.push(r.url()));
      await page.goto("/?gl=force");
      const stage = await heroMode(page);
      await expect(stage).toHaveAttribute("data-hero-reason", "reduced-motion");
      await page.waitForTimeout(1500);
      expect(loaded).toEqual([]);
      await expect(page.getByTestId("hero-gl")).toHaveCount(0);
      await expect(page.getByTestId("hero").locator("[data-catch-mode=loop]").getByTestId("catch-payout")).toHaveText("$450.00");
    });
  });

  test.describe("no JavaScript", () => {
    test.use({ javaScriptEnabled: false });
    test("shows the server-rendered SVG", async ({ page }) => {
      await page.goto("/");
      const hero = page.getByTestId("hero");
      await expect(hero.getByRole("heading", { level: 1 })).toHaveText("Wicked out? Paid out.");
      await expect(hero.locator("[data-catch-mode=loop]").getByRole("img")).toBeVisible();
      await expect(hero.locator("[data-catch-mode=loop]").getByTestId("catch-payout")).toHaveText("$450.00");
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
    await page.goto("/?gl=force");
    const stage = await heroMode(page);
    await expect(stage).toHaveAttribute("data-hero-reason", "no-webgl2", { timeout: 10_000 });
    await expect(page.getByTestId("hero").locator("[data-catch-mode=loop]")).toBeVisible();
    await expect(page.getByTestId("hero-gl")).toHaveCount(0);
  });

  test("?gl=off", async ({ page }) => {
    await page.goto("/?gl=off");
    await expect(await heroMode(page)).toHaveAttribute("data-hero-reason", "off");
  });

  for (const [force, reason] of [
    ["context-lost", "context-lost"],
    ["slow", "slow"],
  ] as const) {
    test(`lab: forced ${force} returns to the SVG`, async ({ page }) => {
      test.setTimeout(45_000);
      await page.goto("/brand/lab?gl=force");
      await page.getByTestId(`lab-force-${force}`).click();
      const stage = page.getByTestId("lab-hero").locator("[data-hero-mode]");
      await stage.scrollIntoViewIfNeeded();
      await expect(stage).toHaveAttribute("data-hero-reason", reason, { timeout: 25_000 });
      await expect(page.getByTestId("lab-hero").getByTestId("hero-gl")).toHaveCount(0);
    });
  }
});

test("lab: the SVG and the GL scene tell the same moment", async ({ page }) => {
  await page.goto("/brand/lab?gl=force");
  await expect(page.getByTestId("lab-quality")).toContainText("Draw calls", { timeout: 20_000 });
  const svg = page.locator("[data-catch-mode=controlled]");
  const gl = page.getByTestId("lab-gl");
  for (const [t, label, pay] of [
    [0, "Watching Pyth", "$0.00"],
    [3600, "Touched. Cover pays", "$0.00"],
    [3900, "Touched. Cover pays", "$340.14"],
    [4700, "Touched. Cover pays", "$450.00"],
    [6000, "Touched. Cover pays", "$450.00"],
  ] as const) {
    await page.getByTestId(`lab-stop-${t}`).click();
    await expect(svg.getByTestId("catch-payout")).toHaveText(pay);
    await expect(gl.getByTestId("gl-payout")).toHaveText(pay);
    await expect(svg.getByTestId("catch-readout")).toContainText(label);
    await expect(gl.getByTestId("gl-readout")).toContainText(label);
  }
  const calls = Number(await page.getByTestId("lab-quality").locator("dd").first().textContent());
  expect(calls).toBeLessThanOrEqual(12);
  const tris = Number((await page.getByTestId("lab-quality").locator("dd").nth(1).textContent())?.replace(/,/g, ""));
  expect(tris).toBeLessThanOrEqual(60_000);
});
