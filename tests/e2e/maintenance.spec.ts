import { expect, test, type Page } from "@playwright/test";

/** Maintenance smoke: report an issue in the sheet, start it, resolve it with a cost. Each run makes a new ticket. */
const PASSWORD = process.env.SEED_PASSWORD ?? "rentals-demo-2026";

async function logIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/");
}

test("new ticket → start → resolve", async ({ page }) => {
  test.setTimeout(90_000);
  await logIn(page, "manager@example.com"); // Maple Street only
  await page.goto("/lt/maintenance");
  await expect(page.getByRole("heading", { name: "Maintenance Tickets" })).toBeVisible();
  await page.getByRole("button", { name: "New Ticket" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Title").fill("Gutter clogged");
  await sheet.getByLabel("Priority").click();
  await page.getByRole("option", { name: "High" }).click();
  await sheet.getByRole("button", { name: "Create Ticket" }).click();

  await expect(page).toHaveURL(/\/lt\/maintenance\/[^/]+$/);
  await expect(page.getByRole("heading", { name: "Gutter clogged", level: 1 })).toBeVisible();
  await expect(page.getByText("Reported", { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: "Start" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Start" }).click();
  await expect(page.getByText("Work started.")).toBeVisible();
  await page.getByRole("button", { name: "Resolve" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("What was done").fill("Cleared leaves from gutter and downspout");
  await dlg.getByLabel("Cost").fill("120");
  await dlg.getByRole("button", { name: "Resolve" }).click();
  await expect(page.getByText("Ticket resolved.")).toBeVisible();
  await expect(page.getByText("Resolved", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("$120.00")).toBeVisible();
});

test("maintenance list on a phone @phone", async ({ page }) => {
  await logIn(page, "owner@example.com");
  await page.goto("/lt/maintenance");
  await expect(page.getByText("Urgent or High", { exact: true })).toBeVisible();
  await page.getByRole("cell", { name: /Porch light out/ }).click();
  await expect(page.getByRole("heading", { name: "Porch light out", level: 1 })).toBeVisible();
});
