import { expect, test, type Page } from "@playwright/test";

/** D-072: the owner uploads an agreement file, opens it, and retires it; a manager can't open the page. */
const PASSWORD = process.env.SEED_PASSWORD ?? "rentals-demo-2026";
const PDF = Buffer.from(
  "%PDF-1.4\n% e2e agreement\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n",
);

async function logIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/");
}

test("Admin → Agreements: upload, open, retire", async ({ page }) => {
  const name = `E2E lease ${Date.now()}`;
  await logIn(page, "owner@example.com");
  await page.goto("/admin/agreements");
  await expect(
    page.getByRole("heading", { name: "Agreements", level: 1 }),
  ).toBeVisible({ timeout: 20_000 });
  await page.waitForLoadState("networkidle");

  const longTerm = page
    .locator("section", { hasText: "Long-term leases" })
    .first();
  await longTerm.getByRole("button", { name: "Upload" }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Name").fill(name);
  await d.getByRole("button", { name: "Upload" }).click();
  await expect(d.getByText("Choose a file.")).toBeVisible();
  await d
    .locator("input[type=file]")
    .setInputFiles({
      name: "lease.pdf",
      mimeType: "application/pdf",
      buffer: PDF,
    });
  await d.getByRole("button", { name: "Upload" }).click();
  await expect(d).toBeHidden();

  const row = page.locator("li", { hasText: name });
  await expect(row).toBeVisible();
  try {
    const href = await row
      .getByRole("link", { name: "Open" })
      .getAttribute("href");
    const res = await page.request.get(href!);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("application/pdf");

    // A property can pick it.
    await expect(
      page
        .getByRole("combobox", {
          name: /long-term agreement for Maple Street Duplex/i,
        })
        .getByRole("option", { name, exact: true }),
    ).toHaveCount(1, { timeout: 15_000 });
  } finally {
    // Always retire it, so new leases on this database never get the test file.
    await page.keyboard.press("Escape");
    await row.getByRole("button", { name: "Retire" }).click();
    await page
      .getByRole("alertdialog")
      .or(page.getByRole("dialog"))
      .getByRole("button", { name: "Retire" })
      .click();
    await expect(
      page.locator("li", { hasText: name }).getByText("Retired"),
    ).toBeAttached();
  }
});

test("a manager without company settings can't open Agreements", async ({
  page,
}) => {
  await logIn(page, "manager@example.com");
  await page.goto("/admin/agreements");
  await expect(
    page.getByRole("heading", { name: "Agreements", level: 1 }),
  ).toHaveCount(0);
});
