import "dotenv/config";
import { expect, test, type Page } from "@playwright/test";

/** The bottom bar on phones and tablets (D-089): sections pop up their pages; the sidebar takes over on a computer. */
const PASSWORD = process.env.SEED_PASSWORD ?? "rentals-demo-2026";

async function logIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/");
}

test("bottom bar: a section pops up its pages, and picking one opens it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await logIn(page, "owner@example.com");
  const bar = page.getByRole("navigation", { name: "Sections" });
  await expect(bar.getByRole("button")).toHaveText(["Long-Term", "Short-Term", "Admin"]);

  // Tapping a section stays on the page and shows everything in it.
  await bar.getByRole("button", { name: "Long-Term" }).click();
  await expect(page).toHaveURL("/");
  const card = bar.getByRole("group", { name: "Long-Term Rentals" });
  await expect(card.getByRole("link")).toHaveText(["Dashboard", "Invoices", "Payments", "Maintenance", "Expenses", "Reports", "Properties", "Leases", "Tenants"]);

  // Another section swaps the card; Escape closes it and returns to its button.
  await bar.getByRole("button", { name: "Admin" }).click();
  await expect(card).toHaveCount(0);
  await expect(bar.getByRole("link", { name: "Payment page" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bar.getByRole("group")).toHaveCount(0);
  await expect(bar.getByRole("button", { name: "Admin" })).toBeFocused();

  // Tapping the page behind closes it too.
  await bar.getByRole("button", { name: "Long-Term" }).click();
  await page.mouse.click(195, 90);
  await expect(card).toHaveCount(0);

  await bar.getByRole("button", { name: "Long-Term" }).click();
  await card.getByRole("link", { name: "Tenants" }).click();
  await expect(page).toHaveURL("/lt/tenants");
  await expect(card).toHaveCount(0);
  await bar.getByRole("button", { name: "Long-Term" }).click();
  await expect(card.getByRole("link", { name: "Tenants" })).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Escape");

  // Rows are cards on a phone, and sorting is still there.
  await page.getByRole("combobox", { name: "Sort by" }).selectOption({ label: "Email" });
  await expect(page).toHaveURL(/sort=email/);

  // A tablet keeps the bar; a computer has the sidebar instead.
  await page.setViewportSize({ width: 820, height: 1180 });
  await expect(bar).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(bar).toBeHidden();
  await expect(page.getByRole("navigation", { name: "Modules" })).toBeVisible();
});

test("bottom bar: only the areas a manager may open", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await logIn(page, "manager@example.com");
  await expect(page.getByRole("navigation", { name: "Sections" }).getByRole("button")).toHaveText(["Long-Term", "Short-Term"]);
});

test("guest site: trips and help from the bottom bar", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/stay");
  const bar = page.getByRole("navigation", { name: "Site menu" });
  await bar.getByRole("button", { name: "Help" }).click();
  await expect(bar.getByRole("link", { name: /^Call / })).toHaveAttribute("href", /^tel:\+?\d{10,}$/);
  await bar.getByRole("link", { name: "Find a trip" }).click();
  await expect(page).toHaveURL("/stay/trips");
  await bar.getByRole("link", { name: "My trips" }).click();
  await expect(page).toHaveURL("/stay/account");
});
