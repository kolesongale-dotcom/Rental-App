import { expect, test, type Page } from "@playwright/test";

/** Dashboard and reports smoke: panels render, period switch works, CSV downloads, no sideways scroll on a phone. */
const PASSWORD = process.env.SEED_PASSWORD ?? "rentals-demo-2026";

async function logIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/");
}

test("dashboard to reports, switch period, download CSV", async ({ page }) => {
  await logIn(page, "owner@example.com");
  await page.goto("/lt");
  await expect(page.getByRole("heading", { name: "Needs Attention" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recent Activity" })).toBeVisible();
  await page.getByRole("link", { name: "Open reports" }).click();
  await expect(page.getByRole("heading", { name: "Income and Expenses", level: 1 })).toBeVisible();
  await page.getByRole("navigation", { name: "Period" }).getByRole("link", { name: "Last Year" }).click();
  await expect(page).toHaveURL(/period=last_year/);
  await expect(page.getByRole("navigation", { name: "Period" }).getByRole("link", { name: "Last Year" })).toHaveAttribute("aria-current", "page");
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download CSV" }).click();
  expect((await download).suggestedFilename()).toMatch(/^income-expenses-\d{4}-01-01-to-\d{4}-12-31\.csv$/);
});

test("reports fit a phone screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await logIn(page, "owner@example.com");
  for (const path of ["/lt", "/lt/reports"]) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(1);
  }
});
