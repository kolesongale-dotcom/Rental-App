import { expect, test } from "@playwright/test";

const PASSWORD = process.env.SEED_PASSWORD ?? "rentals-demo-2026";

/** Admin → Company (D-091): new contact details show on the landing page. Puts the demo phone back. */
test("company phone: a bad one is refused, a good one shows on the landing page @phone", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email address").fill("owner@example.com");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/");

  await page.goto("/admin/company");
  const phone = page.getByLabel(/^Phone/);
  const before = await phone.inputValue();
  await phone.fill("123");
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expect(page.getByText("Enter a full phone number")).toBeVisible();

  await phone.fill("717 555 0188");
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expect(page.getByText("Company details saved.")).toBeVisible();
  await page.goto("/welcome");
  await expect(page.getByRole("link", { name: "(717) 555-0188" })).toHaveAttribute("href", "tel:7175550188");

  await page.goto("/admin/company");
  await expect(phone).toHaveValue("(717) 555-0188");
  await phone.fill(before);
  await page.getByRole("button", { name: "Save Changes" }).click();
  await expect(page.getByText("Company details saved.")).toBeVisible();
});
