import { expect, test, type Page } from "@playwright/test";

/**
 * Short-term slice 1: edit a listing, add and remove a season, block nights, see an
 * overlapping block refused, release it. Leaves the demo data as it found it
 * (the listing subtitle is changed and then put back).
 */
const PASSWORD = process.env.SEED_PASSWORD ?? "rentals-demo-2026";
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

async function logIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/");
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const plusDays = (s: string, n: number) => iso(new Date(Date.parse(`${s}T00:00:00Z`) + n * 86_400_000));
const rangeText = (a: string, b: string) => {
  const [ay, am, ad] = a.split("-").map(Number);
  const [by, bm, bd] = b.split("-").map(Number);
  return ay === by ? `${MON[am - 1]} ${ad} – ${MON[bm - 1]} ${bd}, ${by}` : `${MON[am - 1]} ${ad}, ${ay} – ${MON[bm - 1]} ${bd}, ${by}`;
};

test("listing edit → season → block nights → overlap refused → release", async ({ page }) => {
  test.setTimeout(120_000);
  await logIn(page, "owner@example.com");

  // Listing: open and edit.
  await page.goto("/st/listings");
  await expect(page.getByRole("heading", { name: "Listings", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Ridge Road Cabin" }).first().click();
  await expect(page.getByRole("heading", { name: "Ridge Road Cabin", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Edit" }).first().click();
  const subtitle = `Whole cabin in the woods (${Date.now()})`;
  await page.getByLabel("Subtitle").fill(subtitle);
  await page.getByRole("button", { name: "Save Listing" }).click();
  await expect(page).toHaveURL(/\/st\/listings\/[^/]+$/);
  await expect(page.getByText(subtitle)).toBeVisible();

  // Price check runs against the live rules.
  await page.getByRole("button", { name: "Check Price" }).click();
  await expect(page.getByText("Total", { exact: true })).toBeVisible();

  // Rate plan: add a season, then remove it.
  await page.getByRole("link", { name: /Standard/ }).first().click();
  await expect(page.getByRole("heading", { name: "Standard", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Add season" }).click();
  const dlg = page.getByRole("dialog");
  const name = `Test season ${Date.now() % 100000}`;
  await dlg.getByLabel("Name").fill(name);
  await dlg.getByLabel("First night").fill("2028-12-20");
  await dlg.getByLabel("Last night").fill("2028-12-31");
  await dlg.getByLabel("Nightly price").fill("410");
  await dlg.getByRole("button", { name: "Add Season" }).click();
  await expect(page.getByText("Season added.")).toBeVisible();
  await expect(page.getByText(name)).toBeVisible();
  await page.getByRole("button", { name: `Edit ${name}` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Season removed.")).toBeVisible();
  await expect(page.getByText(name)).toHaveCount(0);

  // Calendar: block two nights far ahead, try the same nights again, then release.
  await page.goto("/st/calendar");
  await expect(page.getByRole("heading", { name: "Calendar", level: 1 })).toBeVisible();
  const start = plusDays(iso(new Date()), 400 + Math.floor(Math.random() * 300));
  const last = plusDays(start, 1);
  const block = async () => {
    await page.getByLabel("Unit", { exact: true }).selectOption({ index: 1 });
    await page.getByLabel("First blocked night").fill(start);
    await page.getByLabel("Last blocked night").fill(last);
    await page.getByLabel("Note").fill("e2e hold");
    await page.getByRole("button", { name: "Block Nights" }).click();
  };
  await block();
  await expect(page.getByText("Nights blocked.")).toBeVisible();
  const row = page.getByRole("listitem").filter({ hasText: rangeText(start, last) });
  await expect(row).toBeVisible();

  await block();
  await expect(page.getByRole("alert").filter({ hasText: /overlap a hold/ })).toBeVisible();

  await row.getByRole("button", { name: "Release" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Release" }).click();
  await expect(page.getByText("Nights released.")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: rangeText(start, last) })).toHaveCount(0);

  // Put the demo subtitle back.
  await page.goto("/st/listings");
  await page.getByRole("link", { name: "Ridge Road Cabin" }).first().click();
  await page.getByRole("link", { name: "Edit" }).first().click();
  await page.getByLabel("Subtitle").fill("Whole cabin in the woods");
  await page.getByRole("button", { name: "Save Listing" }).click();
  await expect(page.getByText("Whole cabin in the woods", { exact: true })).toBeVisible();
});

test("calendar on a phone @phone", async ({ page }) => {
  await logIn(page, "owner@example.com");
  await page.goto("/st/calendar");
  await expect(page.getByRole("heading", { name: "Calendar", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: /Owner hold/ }).first()).toBeAttached();
  // The month grid scrolls inside its own box; the page itself doesn't scroll sideways.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("manager sees only their properties", async ({ page }) => {
  await logIn(page, "manager@example.com"); // Maple Street only, no short-term units
  await page.goto("/st/listings");
  await expect(page.getByText("Ridge Road Cabin")).toHaveCount(0);
  await page.goto("/st/calendar");
  await expect(page.getByText("No short-term units")).toBeVisible();
});
