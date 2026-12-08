import { expect, test, type Page } from "@playwright/test";

/** Short-term slice 4: the Today page and Reports, by role. */
const PASSWORD = process.env.SEED_PASSWORD ?? "rentals-demo-2026";

async function logIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/");
}

test("Today shows the day's stays, tasks and money @phone", async ({ page }) => {
  await logIn(page, "owner@example.com");
  await page.goto("/st");
  await expect(page.getByRole("heading", { name: "Today", level: 1 })).toBeVisible({ timeout: 20_000 });
  for (const label of ["Arrivals", "Departures", "In house", "Tasks due", "Owed"]) await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
  for (const heading of ["Arriving today", "Leaving today", "Needs attention", "Next 7 days"]) await expect(page.getByText(heading, { exact: true })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("Reports: periods, property filter and CSV; staff can't open it", async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await logIn(page, "owner@example.com");
  await page.goto("/st/reports");
  await expect(page.getByRole("heading", { name: "Reports", level: 1 })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Occupancy", { exact: true }).first()).toBeVisible();
  // Only properties with short-term units are offered.
  const props = page.getByRole("navigation", { name: "Property" });
  await expect(props.getByRole("link", { name: "Ridge Road Cabin" })).toBeVisible();
  await expect(props.getByRole("link", { name: "Maple Street Duplex" })).toHaveCount(0);
  await page.getByRole("navigation", { name: "Period" }).getByRole("link", { name: "This month" }).click();
  await expect(page).toHaveURL(/period=month/);
  const csv = await page.request.get("/api/reports/short-term?period=year");
  expect(csv.status()).toBe(200);
  expect(await csv.text()).toMatch(/^Month,Nights for sale,Nights sold,Occupancy %/);
  await ctx.close();

  const staff = await browser.newContext();
  const sp = await staff.newPage();
  await logIn(sp, "staff@example.com");
  await sp.goto("/st/reports");
  await expect(sp.getByText("No access").first()).toBeVisible({ timeout: 20_000 });
  expect((await sp.request.get("/api/reports/short-term")).status()).toBe(403);
  await staff.close();
});
