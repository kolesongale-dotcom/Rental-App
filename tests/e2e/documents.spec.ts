import { expect, test, type Page } from "@playwright/test";

/** Documents smoke: upload a PDF to the seeded Maple lease, open it, then delete it (repeatable). */
const PASSWORD = process.env.SEED_PASSWORD ?? "rentals-demo-2026";
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");

async function logIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/");
}

test("upload a lease document, open it, delete it", async ({ page }) => {
  test.setTimeout(90_000);
  await logIn(page, "manager@example.com");
  await page.goto("/lt/leases");
  await page.getByRole("cell", { name: /Avery Nolan/ }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Open Lease" }).click();
  await expect(page.getByRole("heading", { name: /^Lease LSE-/, level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Documents", exact: true }).click();
  await expect(page).toHaveURL(/\/documents$/);

  const title = `Signed lease ${Date.now()}`;
  await page.getByRole("button", { name: "Upload Document" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("File").setInputFiles({ name: "signed-lease.pdf", mimeType: "application/pdf", buffer: PDF });
  await sheet.getByLabel("Name").fill(title);
  await sheet.getByRole("checkbox", { name: /Share with the tenant/ }).click();
  await sheet.getByRole("button", { name: "Upload" }).click();
  await expect(page.getByText("Document uploaded.")).toBeVisible();
  const row = page.getByRole("row", { name: new RegExp(title) });
  await expect(row.getByText("Shared")).toBeVisible();

  const href = await row.getByRole("link", { name: title }).getAttribute("href");
  const res = await page.request.get(href!);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("application/pdf");

  await row.getByRole("button", { name: `Actions for ${title}` }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Document deleted.")).toBeVisible();
  await expect(page.getByRole("row", { name: new RegExp(title) })).toHaveCount(0);
  expect((await page.request.get(href!)).status()).toBe(404);
});
