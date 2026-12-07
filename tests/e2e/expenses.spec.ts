import { expect, test, type Page } from "@playwright/test";

/** Expenses smoke: record an expense with a receipt, open the receipt, void it (repeatable: unique vendor). */
const PASSWORD = process.env.SEED_PASSWORD ?? "rentals-demo-2026";
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

async function logIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/");
}

test("record an expense with a receipt, then void it", async ({ page }) => {
  test.setTimeout(90_000);
  await logIn(page, "manager@example.com");
  await page.goto("/lt/expenses");
  await expect(page.getByRole("heading", { name: "Expenses", level: 1 })).toBeVisible();

  const vendor = `Gutter Pros ${Date.now()}`;
  await page.getByRole("button", { name: "Record Expense" }).click();
  const sheet = page.getByRole("dialog");
  // The manager has one property, so it is preselected.
  await sheet.getByLabel("Amount").fill("240.00");
  await sheet.getByRole("combobox", { name: "Category" }).click();
  await page.getByRole("option", { name: /^Repairs/ }).click();
  await sheet.getByLabel("Paid to").fill(vendor);
  await sheet.getByLabel("What for").fill("Cleaned gutters");
  await sheet.getByLabel("Receipt").setInputFiles({ name: "gutters.pdf", mimeType: "application/pdf", buffer: PDF });
  await sheet.getByRole("button", { name: "Record Expense" }).click();
  await expect(page.getByText("Expense recorded.")).toBeVisible();

  const row = page.getByRole("row", { name: new RegExp(vendor) });
  await expect(row.getByText("$240.00")).toBeVisible();
  const href = await row.getByRole("link", { name: "View receipt" }).getAttribute("href");
  const res = await page.request.get(href!);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("application/pdf");

  await row.getByRole("button", { name: /^Actions for \$240\.00/ }).click();
  await page.getByRole("menuitem", { name: "Void" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Reason").fill("Test entry");
  await dialog.getByRole("button", { name: "Void Expense" }).click();
  await expect(page.getByText("Expense voided.")).toBeVisible();
  await expect(page.getByRole("row", { name: new RegExp(vendor) }).getByText("Voided", { exact: true })).toBeVisible();
});

test("recurring bills tab lists schedules", async ({ page }) => {
  await logIn(page, "manager@example.com");
  await page.goto("/lt/expenses");
  await page.getByRole("link", { name: "Recurring Bills" }).click();
  await expect(page).toHaveURL(/\/lt\/expenses\/recurring/);
  await expect(page.getByRole("button", { name: "Add Recurring Bill" })).toBeVisible();
});
