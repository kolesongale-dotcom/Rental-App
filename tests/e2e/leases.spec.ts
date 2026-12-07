import { expect, test, type Page } from "@playwright/test";

/**
 * Phase 2 slice 1 smoke: assign a tenant to a vacant unit (creates a lease and
 * its invoices), add a charge to an invoice, then record the move-out.
 * Needs the demo seed (Maple Street Duplex, Unit B vacant, tenant Riley Ortiz
 * without a lease). Repeatable: the move-out frees the unit and tenant again.
 */
const PASSWORD = process.env.SEED_PASSWORD ?? "rentals-demo-2026";

async function logIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/");
}

test("assign tenant → lease with invoices → adjust invoice → move out", async ({ page }) => {
  await logIn(page, "owner@example.com");

  await page.goto("/lt/properties");
  await page.getByRole("cell", { name: "Maple Street Duplex", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Maple Street Duplex", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Units", exact: true }).click();

  await page.getByRole("button", { name: "Actions for Unit B" }).click();
  await page.getByRole("menuitem", { name: "Assign Tenant" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Assign Tenant" })).toBeVisible();
  await sheet.getByRole("checkbox", { name: /Riley Ortiz/ }).click();
  await expect(sheet.getByRole("textbox", { name: "Rent", exact: true })).toHaveValue("1450.00"); // asking rent pre-filled
  await sheet.getByRole("button", { name: "Create Lease" }).click();

  await expect(page).toHaveURL(/\/lt\/leases\/[^/]+$/);
  await expect(page.getByRole("heading", { name: /^Lease LSE-/, level: 1 })).toBeVisible();
  await expect(page.getByText("Riley Ortiz").first()).toBeVisible();

  // Work only on the lease just created, never on seeded leases.
  const leaseUrl = new URL(page.url()).pathname;
  await page.goto(`${leaseUrl}/invoices`);
  await page.locator("tbody tr").first().click();
  await expect(page).toHaveURL(new RegExp(`${leaseUrl}/invoices/[^/]+$`));
  await expect(page.getByRole("heading", { name: /^Invoice INV-/, level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Adjust" }).click();
  await page.getByLabel("Amount").fill("50");
  await page.getByLabel("Reason").fill("Key replacement");
  await page.getByRole("button", { name: "Add Adjustment" }).click();
  await expect(page.getByRole("cell", { name: /Key replacement/ })).toBeVisible();

  await page.goto(leaseUrl);
  await expect(page.getByText("Riley Ortiz").first()).toBeVisible();
  await page.getByRole("button", { name: "Move Out" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Record Move-Out" }).click();
  await expect(page.getByText(/Move-out recorded/)).toBeVisible();
  await expect(page.getByText("Terminated").first()).toBeVisible();
});

test("leases list shows stats and a detail sheet @phone", async ({ page }) => {
  await logIn(page, "owner@example.com");
  await page.goto("/lt/leases");
  await expect(page.getByText("Active Leases", { exact: true })).toBeVisible();
  await page.getByRole("cell", { name: /Sam Whitfield/ }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Open Lease" })).toBeVisible();
});
