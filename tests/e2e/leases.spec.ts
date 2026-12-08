import { expect, test, type Page } from "@playwright/test";

/**
 * Phase 2 smoke: assign a tenant to a vacant unit (creates a lease and its
 * invoices), add a charge to an invoice, record a payment for it, open the
 * receipt, void the payment, then record the move-out.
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

test("assign tenant → invoices → adjust → payment → receipt → void → move out", async ({ page }) => {
  test.setTimeout(90_000); // long end-to-end flow on the dev server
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
  // The end date is required, and the lease rolls month-to-month after it unless unchecked (D-080).
  const end = new Date();
  end.setFullYear(end.getFullYear() + 1);
  await sheet.getByLabel("Lease end date").fill(end.toISOString().slice(0, 10));
  await expect(sheet.getByRole("checkbox", { name: /Continues month-to-month/ })).toBeChecked();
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
  const invoiceUrl = new URL(page.url()).pathname;

  // Record a payment for the whole balance (pre-filled), by check.
  await page.getByRole("button", { name: "Record Payment" }).click();
  const pay = page.getByRole("dialog");
  await expect(pay.getByRole("heading", { name: "Record Payment" })).toBeVisible();
  await expect(pay.getByText("paid in full")).toBeVisible(); // live preview of how it's applied
  await pay.getByLabel("Check number").fill("2045");
  await pay.getByRole("button", { name: "Record Payment" }).click();
  await expect(page.getByText("Payment recorded.")).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Invoice INV-/, level: 1 })).toBeVisible();
  await expect(page.locator("main").getByText("Paid", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Record Payment" })).toHaveCount(0);

  // Receipt, then void (bounced check): the invoice opens again.
  await page.getByRole("link", { name: /Check #2045/ }).click();
  await expect(page.getByRole("heading", { name: /^Payment RCT-/, level: 1 })).toBeVisible();
  await expect(page.getByText("Payment receipt")).toBeVisible();
  await expect(page.getByText("Paid in full")).toBeVisible();
  await page.getByRole("button", { name: "Void" }).click();
  await page.getByRole("dialog").getByLabel("Reason").fill("Check returned unpaid");
  await page.getByRole("dialog").getByRole("button", { name: "Void Payment" }).click();
  await expect(page.getByText(/Payment voided/)).toBeVisible();
  await expect(page.getByText("Check returned unpaid")).toBeVisible();
  await page.goto(invoiceUrl);
  await expect(page.getByRole("button", { name: "Record Payment" })).toBeVisible();

  await page.goto(leaseUrl);
  await expect(page.getByText("Riley Ortiz").first()).toBeVisible();
  await page.getByRole("button", { name: "Move Out" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Record Move-Out" }).click();
  await expect(page.getByText(/Move-out recorded/)).toBeVisible();
  await expect(page.getByText("Terminated").first()).toBeVisible();
});

test("payments list shows totals and opens a receipt @phone", async ({ page }) => {
  await logIn(page, "owner@example.com");
  await page.goto("/lt/payments");
  await expect(page.getByText("Collected This Month", { exact: true })).toBeVisible();
  await page.locator("tbody tr").first().click();
  await expect(page.getByRole("heading", { name: /^Payment RCT-/, level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Print Receipt" })).toBeVisible();
});

test("leases list shows stats and a detail sheet @phone", async ({ page }) => {
  await logIn(page, "owner@example.com");
  // Search by name: leases added by hand can push the seeded one onto page 2.
  await page.goto("/lt/leases?search=Whitfield");
  await expect(page.getByText("Active Leases", { exact: true })).toBeVisible();
  await page.getByRole("cell", { name: /Sam Whitfield/ }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Open Lease" })).toBeVisible();
});
