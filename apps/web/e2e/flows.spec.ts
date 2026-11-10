import { expect, test, type Page } from "@playwright/test";

const DEMO = "kgERWXbLfq6MHcWLd86a5dpmSvM86QhQrQjL2gGPbnD";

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

test("banner states the cluster and links the faucet", async ({ page }) => {
  await page.goto("/");
  const banner = page.getByTestId("cluster-banner");
  await expect(banner).toContainText("Devnet");
  await expect(banner.getByRole("link", { name: /Get test USDC/ })).toHaveAttribute("href", /pm-amm/);
});

test("manual position to quote", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("tab-manual").click();
  await page.getByRole("button", { name: "Fill an example" }).click();
  await page.getByTestId("add-position").click();
  const card = page.getByTestId("position-card");
  await expect(card).toHaveCount(1);
  await expect(card.getByTestId("selected-market")).toContainText("SOL<=");
  await expect(card.getByTestId("premium")).toContainText("$");
  await expect(card.getByTestId("premium-pct")).toContainText("%");
  await expect(card.getByTestId("payout")).toHaveText("$250.00");
  // moving the slider re-quotes
  await card.getByTestId("coverage-slider").fill("100");
  await expect(card.getByTestId("payout")).toHaveText("$500.00");
});

test("manual form rejects an impossible liquidation price", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("tab-manual").click();
  await page.getByLabel("Size (USD)").fill("5000");
  await page.getByLabel("Collateral (USD)").fill("500");
  await page.getByLabel("Entry price").fill("150");
  await page.getByLabel("Liquidation price").fill("160");
  await page.getByTestId("add-position").click();
  await expect(page.getByTestId("error-note")).toContainText("below the entry price");
});

test("high leverage position says which barrier is missing", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("tab-manual").click();
  await page.getByLabel("Size (USD)").fill("10000");
  await page.getByLabel("Collateral (USD)").fill("400");
  await page.getByLabel("Entry price").fill("148");
  await page.getByLabel("Liquidation price").fill("143");
  await page.getByTestId("add-position").click();
  await expect(page.getByTestId("no-market")).toContainText("Missing barrier");
});

test("paste wallet to positions", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("tab-paste").click();
  await page.getByTestId("paste-input").fill("not-an-address");
  await page.getByTestId("paste-load").click();
  await expect(page.getByTestId("error-note")).toContainText("does not look like");
  await page.getByTestId("paste-input").fill(DEMO);
  await page.getByTestId("paste-load").click();
  await expect(page.getByTestId("position-card")).toHaveCount(3);
});

test("buy flow reaches the success state and lands in the portfolio", async ({ page }) => {
  await page.goto("/");
  await connect(page);
  await page.getByTestId("protect-button").first().click();
  await expect(page.getByTestId("tx-pending")).toBeVisible();
  const ok = page.getByTestId("tx-success").first();
  await expect(ok).toContainText("Position protected");
  await expect(ok.getByTestId("explorer-link")).toHaveAttribute("href", /explorer\.solana\.com\/tx\/.+cluster=devnet/);
  await page.goto("/portfolio");
  await expect(page.getByTestId("cover-row")).toHaveCount(6);
});

test("buy from a market detail page, then sell", async ({ page }) => {
  await page.goto("/markets");
  await page.getByTestId("market-row").first().click();
  await expect(page.getByTestId("market-title")).toBeVisible();
  await connect(page);
  await page.getByTestId("trade-amount").fill("20");
  await expect(page.getByTestId("trade-premium")).toContainText("$");
  await page.getByTestId("trade-submit").click();
  await expect(page.getByTestId("tx-success")).toContainText("Cover purchased");
  await page.getByTestId("trade-sell").click();
  await page.getByTestId("trade-amount").fill("20");
  await page.getByTestId("trade-submit").click();
  await expect(page.getByTestId("tx-success")).toContainText("Cover sold");
});

test("a failed transaction shows the error state", async ({ page }) => {
  await page.goto("/");
  await connect(page);
  await page.evaluate(() => window.__backstopMock?.failNext("Simulated failure"));
  await page.getByTestId("protect-button").first().click();
  await expect(page.getByTestId("tx-error")).toContainText("Simulated failure");
});

test("claim flow", async ({ page }) => {
  await page.goto("/portfolio");
  await connect(page);
  await expect(page.getByTestId("stat-claimable")).toHaveText("$40.00");
  await page.getByTestId("claim-button").click();
  await expect(page.getByTestId("tx-success")).toContainText("Winnings claimed");
  await expect(page.getByTestId("claim-button")).toHaveCount(0);
  await expect(page.getByTestId("stat-claimable")).toHaveText("$0.00");
});

test("underwrite: deposit works while open, blocked while live", async ({ page }) => {
  await page.goto("/underwrite");
  await connect(page);
  await expect(page.getByTestId("epoch-state")).toHaveText("Open");
  await page.getByTestId("vault-amount").fill("100");
  await page.getByTestId("vault-submit").click();
  await expect(page.getByTestId("tx-success")).toContainText("Deposit confirmed");
  await page.evaluate(() => window.__backstopMock?.setVaultState("live"));
  await page.reload();
  await expect(page.getByTestId("epoch-state")).toHaveText("Live");
  await expect(page.getByTestId("vault-submit")).toBeDisabled();
});

test("how it works and markets render", async ({ page }) => {
  await page.goto("/how-it-works");
  await expect(page.getByRole("heading", { name: "The touch rule" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "The grace period" })).toBeVisible();
  await page.goto("/markets");
  await expect(page.getByTestId("market-row").first()).toBeVisible();
});
