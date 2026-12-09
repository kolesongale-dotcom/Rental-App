import { expect, test, type Page } from "@playwright/test";

/**
 * Short-term slice 3: a confirmed stay brings an agreement, a deposit record and a
 * turnover clean. The guest signs; staff see the signature, take the deposit, work
 * the clean's checklist and mark it done, then cancel the stay and return the deposit.
 */
const PASSWORD = process.env.SEED_PASSWORD ?? "rentals-demo-2026";

async function logIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/");
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const plusDays = (s: string, n: number) => iso(new Date(Date.parse(`${s}T00:00:00Z`) + n * 86_400_000));

test("guest signs the agreement; staff take the deposit and finish the clean", async ({ browser }) => {
  test.setTimeout(240_000);
  const run = Date.now().toString(36);
  const checkIn = plusDays(iso(new Date()), 120 + Math.floor(Math.random() * 180));
  const checkOut = plusDays(checkIn, 3); // some seasons need 3 nights
  const name = `Casey Test ${run}`;

  // ── Guest books and signs.
  const guestCtx = await browser.newContext();
  const guest = await guestCtx.newPage();
  await guest.goto("/stay/ridge-road-cabin");
  await guest.waitForLoadState("networkidle"); // filling before hydration loses the dates
  await guest.getByLabel("Check in", { exact: true }).fill(checkIn);
  await guest.getByLabel("Check out", { exact: true }).fill(checkOut);
  await expect(guest.getByText("Dates Available")).toBeVisible({ timeout: 20_000 });
  await guest.getByRole("button", { name: "Request dates" }).click();
  await expect(guest).toHaveURL(/\/stay\/checkout\//, { timeout: 20_000 });
  await guest.getByLabel("First name").fill("Casey");
  await guest.getByLabel("Last name").fill(`Test ${run}`);
  await guest.getByLabel("Email", { exact: true }).fill(`casey.${run}@example.com`);
  await guest.getByLabel(/I agree to the house rules/).check();
  await guest.getByRole("button", { name: "Send request" }).click();
  await expect(guest).toHaveURL(/\/stay\/trips\/[\w-]+$/, { timeout: 20_000 });
  const tripUrl = guest.url();
  await expect(guest.getByText("$250.00").first()).toBeVisible(); // the deposit line

  // ── Staff accept the request (D-085); that creates the agreement, deposit and clean.
  const staffCtx = await browser.newContext();
  const staff = await staffCtx.newPage();
  await logIn(staff, "owner@example.com");
  await staff.goto(`/st/reservations?q=${encodeURIComponent(run)}`);
  await staff.getByRole("link", { name: new RegExp(name) }).first().click();
  await expect(staff.getByRole("heading", { name, level: 1 })).toBeVisible({ timeout: 20_000 });
  await staff.getByRole("button", { name: "Accept Request" }).click();
  await staff.getByRole("dialog").getByRole("button", { name: "Accept Request" }).click();
  await expect(staff.getByRole("dialog")).toHaveCount(0);
  await guest.goto(tripUrl);

  await guest.getByRole("link", { name: "Read and sign" }).click();
  await expect(guest).toHaveURL(/\/agreement$/, { timeout: 20_000 });
  await expect(guest.getByRole("heading", { name: "Rental agreement", level: 1 })).toBeVisible();
  await expect(guest.getByText(name).first()).toBeVisible();
  await guest.getByRole("button", { name: "Sign agreement" }).click();
  await expect(guest.getByText("Tick the box to agree.")).toBeVisible(); // consent is required
  await guest.getByLabel("Full name").fill(name);
  await guest.getByLabel(/I have read this agreement/).check();
  await guest.getByRole("button", { name: "Sign agreement" }).click();
  await expect(guest.getByText(new RegExp(`Signed by ${name}`))).toBeVisible({ timeout: 20_000 });
  await guest.goto(tripUrl);
  await expect(guest.getByRole("link", { name: "Read the agreement" })).toBeVisible();

  // ── Staff: the stay shows the signature, the deposit and the clean.
  await staff.reload();
  await expect(staff.getByRole("heading", { name, level: 1 })).toBeVisible({ timeout: 20_000 });
  await expect(staff.getByText(`by ${name}`)).toBeVisible();

  await staff.getByRole("button", { name: "Mark received" }).click();
  let dialog = staff.getByRole("dialog");
  await dialog.getByLabel("Reference").fill(`T-${run}`);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(staff.getByText(`#T-${run}`)).toBeVisible();

  await staff.getByRole("link", { name: /Turnover clean: / }).click();
  await expect(staff.getByRole("heading", { name: /Turnover clean/, level: 1 })).toBeVisible({ timeout: 20_000 });
  const first = staff.getByRole("checkbox").first();
  await first.check();
  await expect(first).toBeChecked();
  await expect(staff.getByRole("progressbar", { name: "Checklist progress" })).toHaveAttribute("aria-valuenow", "1");
  await staff.getByRole("button", { name: "Mark Done" }).click();
  dialog = staff.getByRole("dialog");
  await dialog.getByLabel("Notes").fill("All fine.");
  await dialog.getByRole("button", { name: "Mark Done" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(staff.getByText("Done").first()).toBeVisible();
  await expect(staff.getByRole("button", { name: "Reopen" })).toBeVisible();

  // ── Clean up: cancel the stay (the signed agreement stays signed), return the deposit.
  await staff.goBack();
  await staff.reload();
  await staff.getByRole("button", { name: "Cancel Reservation" }).click();
  dialog = staff.getByRole("dialog");
  await dialog.getByLabel(/Reason/).fill("Test booking");
  await dialog.getByRole("button", { name: "Cancel Reservation" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(staff.getByText("Deposit to return").first()).toBeVisible();
  await staff.getByRole("button", { name: "Settle" }).click();
  dialog = staff.getByRole("dialog");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(staff.getByText("Returned").first()).toBeVisible();
  await expect(staff.getByText(`by ${name}`)).toBeVisible();

  await staffCtx.close();
  await guestCtx.close();
});

test("tasks, agreements and the wording page open for the owner", async ({ page }) => {
  await logIn(page, "owner@example.com");
  for (const [path, heading] of [["/st/tasks", "Tasks"], ["/st/tasks/new", "New task"], ["/st/agreements", "Agreements"], ["/st/agreements/terms", /wording/i]] as const) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible({ timeout: 20_000 });
  }
});

test("tasks fit a phone @phone", async ({ page }) => {
  await logIn(page, "owner@example.com");
  await page.goto("/st/tasks");
  await expect(page.getByRole("heading", { name: "Tasks", level: 1 })).toBeVisible({ timeout: 20_000 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
