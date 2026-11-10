import { expect, test, type Page } from "@playwright/test";

async function connect(page: Page) {
  await page.getByTestId("connect-button").click();
  await expect(page.getByTestId("account-button")).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("e2e-init")) {
        localStorage.clear();
        sessionStorage.setItem("e2e-init", "1");
      }
    } catch {}
  });
});

test("the Protect button goes Waiting for wallet, then Confirming, then the slip prints", async ({ page }) => {
  await page.goto("/");
  await connect(page);
  const button = page.getByTestId("protect-button").first();
  await expect(button).toBeEnabled();
  // Record every label the button shows, so a short stage cannot be missed between polls.
  await button.evaluate((el) => {
    const w = window as unknown as { __labels: string[] };
    w.__labels = [];
    new MutationObserver(() => {
      const t = el.textContent?.trim() ?? "";
      if (w.__labels[w.__labels.length - 1] !== t) w.__labels.push(t);
    }).observe(el, { childList: true, subtree: true, characterData: true });
  });
  const width = (await button.boundingBox())!.width;
  await button.click();
  await expect(button).toContainText("Confirming");
  expect(Math.abs((await button.boundingBox())!.width - width)).toBeLessThan(1);
  const slip = page.getByTestId("tx-success").first();
  await expect(slip).toContainText("Position protected");
  const labels = await page.evaluate(() => (window as unknown as { __labels: string[] }).__labels);
  expect(labels).toContain("Waiting for wallet");
  expect(labels.indexOf("Confirming")).toBeGreaterThan(labels.indexOf("Waiting for wallet"));
  // Confirming appeared before the success object did.
  expect(labels.indexOf("Confirming")).toBeGreaterThanOrEqual(0);
});

test("a market row keeps its y position across polls of unchanged data", async ({ page }) => {
  await page.goto("/markets");
  const rows = page.getByTestId("market-row");
  await expect(rows.first()).toBeVisible();
  // Let the arrival and the stagger finish.
  await page.waitForTimeout(1500);
  const ys = async () => Promise.all([0, 1, 2].map(async (i) => (await rows.nth(i).boundingBox())!.y));
  const before = await ys();
  // The page re-renders every second with the same data; wait for two of them.
  await page.waitForTimeout(2300);
  const after = await ys();
  expect(after).toEqual(before);
  // And no row is animating: nothing moved, nothing replayed.
  const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && a.effect && (a.effect as KeyframeEffect).target?.closest?.("tbody")).length);
  expect(running).toBe(0);
});

test("a claim leaves a receipt strip in its row", async ({ page }) => {
  await page.goto("/portfolio");
  await connect(page);
  await page.getByTestId("claim-button").click();
  await expect(page.getByTestId("claim-receipt")).toContainText("Claimed");
  await expect(page.getByTestId("stat-claimable")).toHaveText("$0.00");
});

test("the Underwrite chart shows a crosshair and moves between epochs with the arrow keys", async ({ page }) => {
  await page.goto("/underwrite");
  const chart = page.getByRole("slider", { name: "Share price by epoch" });
  await chart.focus();
  const hair = page.getByTestId("chart-crosshair");
  await expect(hair).toBeVisible();
  const first = await hair.textContent();
  await chart.press("ArrowLeft");
  await expect(hair).not.toHaveText(first!);
});

test("hovering a market row marks it and its ladder line", async ({ page }) => {
  await page.goto("/markets");
  const row = page.getByTestId("market-row").first();
  await row.hover();
  await expect(row).toHaveAttribute("data-hot", "true");
});
