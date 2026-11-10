import { expect, test } from "@playwright/test";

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

test("the hero scene is visible on Protect", async ({ page }) => {
  await page.goto("/");
  const hero = page.getByTestId("hero");
  await expect(hero).toBeVisible();
  await expect(hero.getByRole("heading", { level: 1 })).toHaveText("Wicked out? Paid out.");
  const scene = hero.locator("[data-catch-mode=loop]");
  await expect(scene).toBeVisible();
  await expect(scene.getByRole("img")).toHaveAttribute("aria-label", /touches the cover line/);
});

test("after Protect the receipt says Covered", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("connect-button").click();
  await page.getByTestId("protect-button").first().click();
  await expect(page.getByTestId("tx-success").first()).toContainText("Covered");
});

test("How it works has the five steps", async ({ page }) => {
  await page.goto("/how-it-works");
  for (const name of [
    "The touch rule",
    "Resolved by Pyth, with no human involved",
    "The grace period",
    "Payout comes at expiry",
    "Who takes the other side",
  ]) {
    await expect(page.getByRole("heading", { level: 2, name })).toBeAttached();
  }
});

test("the nav marks the current page", async ({ page }) => {
  for (const [path, label] of [
    ["/", "Protect"],
    ["/markets", "Markets"],
    ["/portfolio", "Portfolio"],
    ["/underwrite", "Underwrite"],
    ["/how-it-works", "How it works"],
  ] as const) {
    await page.goto(path);
    const nav = page.getByRole("navigation", { name: "Main", exact: true });
    await expect(nav.getByRole("link", { name: label, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(nav.locator("[aria-current=page]")).toHaveCount(1);
  }
});

test("only one primary button in the header-and-page shell when disconnected", async ({ page }) => {
  await page.goto("/portfolio");
  await expect(page.getByTestId("connect-prompt")).toBeVisible();
  await expect(page.locator(".btn-primary:visible")).toHaveCount(1);
});

test.describe("phone width", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the Catch caption does not sit on the price line", async ({ page }) => {
    await page.goto("/");
    const scene = page.locator("[data-catch-mode=loop]");
    const caption = await scene.getByText("Covered for $450.00").boundingBox();
    const svg = await scene.getByRole("img").boundingBox();
    expect(caption && svg).toBeTruthy();
    expect(caption!.y + caption!.height).toBeLessThanOrEqual(svg!.y + 1);
  });

  test("the page does not scroll sideways", async ({ page }) => {
    for (const path of ["/", "/markets", "/portfolio", "/underwrite", "/how-it-works"]) {
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
  });
});
