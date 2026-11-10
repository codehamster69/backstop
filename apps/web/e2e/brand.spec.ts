import { expect, test } from "@playwright/test";

test("motion lab: controlled Catch, rolling number, cover slip", async ({ page }) => {
  await page.goto("/brand/lab");
  const controlled = page.locator("[data-catch-mode=controlled]");
  await expect(controlled.getByRole("img")).toHaveAttribute("aria-label", /touches the cover line/);
  await expect(controlled.getByTestId("catch-payout")).toHaveText("$450.00");

  await page.getByTestId("lab-stop-2000").click();
  await expect(controlled.getByTestId("catch-payout")).toHaveText("$0.00");
  await expect(controlled.getByTestId("catch-readout")).toContainText("Watching Pyth");
  await page.getByTestId("lab-stop-6000").click();
  await expect(controlled.getByTestId("catch-readout")).toContainText("Touched. Cover pays");
  await expect(controlled.getByTestId("catch-payout")).toHaveText("$450.00");

  const rolling = page.getByTestId("lab-rolling");
  await expect(rolling).toHaveText("$450.00");
  await page.getByTestId("lab-roll").click();
  await page.getByTestId("lab-roll").click();
  await expect(rolling).toHaveText("$900.00");

  const slip = page.getByTestId("lab-slip");
  await expect(slip).toHaveAttribute("role", "status");
  await expect(slip).toContainText("Cover slip no. 5fK2w9xQ");
  await expect(slip).toContainText("Covered");
  await page.getByTestId("lab-print").click();
  await expect(slip).toContainText("Position protected");
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("the looping Catch holds its final frame", async ({ page }) => {
    await page.goto("/brand/lab");
    const loop = page.locator("[data-catch-mode=loop]");
    await page.waitForTimeout(1500);
    await expect(loop.getByTestId("catch-payout")).toHaveText("$450.00");
    await loop.getByRole("button", { name: "Replay" }).click();
    await expect(loop.getByTestId("catch-payout")).toHaveText("$450.00");
  });

  test("the sting shows the lockup", async ({ page }) => {
    await page.goto("/brand/sting");
    const sting = page.getByTestId("brand-sting");
    await expect(sting).toContainText("Backstop");
    await expect(sting.getByText("Liquidation, covered.")).toHaveCSS("opacity", "1");
    await expect(page.getByTestId("cluster-banner")).toBeHidden();
  });
});
