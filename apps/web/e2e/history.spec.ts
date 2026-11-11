import { expect, test } from "@playwright/test";

test("portfolio shows a filterable transaction history", async ({ page }) => {
  await page.goto("/portfolio");
  await page.getByTestId("connect-button").click();
  await expect(page.getByTestId("tx-row").first()).toBeVisible();
  const all = await page.getByTestId("tx-row").count();
  await page.getByTestId("tx-filter-claims").click();
  const claims = await page.getByTestId("tx-row").count();
  expect(claims).toBeGreaterThan(0);
  expect(claims).toBeLessThan(all);
  await page.getByTestId("tx-filter-underwriting").click();
  await expect(page.getByTestId("tx-row").first()).toContainText("Backstop vault");
});
