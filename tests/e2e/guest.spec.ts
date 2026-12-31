import { expect, test, type Page } from "@playwright/test";

/**
 * Short-term slice 2: a guest books on /stay with no account, gets a trip page and
 * messages the host; staff see the stay, reply, record a payment and cancel it, and
 * the guest sees both. The stay is cancelled at the end, so its nights open again.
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

test("guest books → trip page → message; staff reply, payment, cancel", async ({ browser }) => {
  test.setTimeout(180_000);
  const run = Date.now().toString(36);
  // Far enough ahead to miss the demo stays; a random spread so reruns don't collide.
  const checkIn = plusDays(iso(new Date()), 120 + Math.floor(Math.random() * 180));
  const checkOut = plusDays(checkIn, 3);

  // ── Guest: no session at all.
  const guestCtx = await browser.newContext();
  const guest = await guestCtx.newPage();
  await guest.goto("/stay");
  await guest.getByRole("link", { name: "View Cabin" }).first().click();
  await expect(guest.getByRole("heading", { name: "Cabin", level: 1 })).toBeVisible();
  await guest.waitForLoadState("networkidle"); // filling before hydration loses the dates
  await guest.getByLabel("Check in", { exact: true }).fill(checkIn);
  await guest.getByLabel("Check out", { exact: true }).fill(checkOut);
  await expect(guest.getByText("Dates Available")).toBeVisible({ timeout: 20_000 });
  await guest.getByRole("button", { name: "Request dates" }).click();
  await expect(guest).toHaveURL(/\/stay\/checkout\//, { timeout: 20_000 });
  await expect(guest.getByRole("heading", { name: "Request these dates" })).toBeVisible();
  await expect(guest.getByText("3 nights")).toBeVisible();

  // Missing consent is refused next to the box.
  await guest.getByLabel("First name").fill("Casey");
  await guest.getByLabel("Last name").fill(`Test ${run}`);
  await guest.getByLabel("Email", { exact: true }).fill(`casey.${run}@example.com`);
  await guest.getByRole("button", { name: "Send request" }).click();
  await expect(guest.getByText("Please accept the house rules and cancellation policy.")).toBeVisible();
  await guest.getByLabel(/I agree to the house rules/).check();
  await guest.getByRole("button", { name: "Send request" }).click();
  await expect(guest).toHaveURL(/\/stay\/trips\/[\w-]+$/, { timeout: 20_000 });
  const tripUrl = guest.url();
  await expect(guest.getByText("Request sent", { exact: true })).toBeVisible();
  const code = (await guest.getByText(/^Confirmation R/).textContent())!.replace("Confirmation", "").trim();
  expect(code).toMatch(/^R[A-Z0-9]{7}$/);

  await guest.getByLabel("Message the host").fill(`Can we check in early? (${run})`);
  await guest.getByRole("button", { name: "Send" }).click();
  await expect(guest.getByText(`Can we check in early? (${run})`)).toBeVisible();

  // ── Staff: find it, reply, record a payment, cancel.
  const staffCtx = await browser.newContext();
  const staff = await staffCtx.newPage();
  await logIn(staff, "owner@example.com");
  await staff.goto(`/st/messages?view=unread&q=${encodeURIComponent(run)}`);
  await staff.getByRole("link", { name: new RegExp(`Casey Test ${run}`) }).click();
  await expect(staff.getByText(`Can we check in early? (${run})`)).toBeVisible();
  await staff.getByLabel("Reply").fill("Yes, from 2 pm.");
  await staff.getByRole("button", { name: "Send" }).click();
  await expect(staff.getByText("Yes, from 2 pm.")).toBeVisible();
  await staff.getByRole("link", { name: "Reservation", exact: true }).click();
  await expect(staff.getByRole("heading", { name: `Casey Test ${run}`, level: 1 })).toBeVisible();
  await expect(staff.getByText(code).first()).toBeVisible();

  // D-085: guests only request; staff accept (the price box keeps the quoted total).
  await staff.getByRole("button", { name: "Accept Request" }).click();
  await staff.getByRole("dialog").getByRole("button", { name: "Accept Request" }).click();
  await expect(staff.getByRole("dialog")).toHaveCount(0);

  await staff.getByRole("button", { name: "Record payment" }).click();
  await staff.getByLabel("Amount").fill("100.00");
  await staff.getByRole("button", { name: "Record Payment" }).click();
  await expect(staff.getByText("Part paid").first()).toBeVisible();

  await staff.getByRole("button", { name: "Cancel Reservation" }).click();
  const dialog = staff.getByRole("dialog");
  await dialog.getByRole("button", { name: "Cancel Reservation" }).click();
  await expect(dialog.getByText(/reason/i).first()).toBeVisible(); // reason is required
  await dialog.getByLabel(/Reason/).fill("Test booking");
  await dialog.getByRole("button", { name: "Cancel Reservation" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(staff.getByText("Test booking").first()).toBeVisible();
  await expect(staff.getByRole("button", { name: "Cancel Reservation" })).toHaveCount(0);

  // ── Guest sees the reply and the cancellation; the nights are open again.
  await guest.goto(tripUrl);
  await expect(guest.getByText("Yes, from 2 pm.")).toBeVisible();
  await expect(guest.getByText("This stay was cancelled")).toBeVisible();
  await expect(guest.getByLabel("Message the host")).toHaveCount(0);

  await staffCtx.close();
  await guestCtx.close();
});

test("find my trip answers the same for unknown codes @phone", async ({ page }) => {
  await page.goto("/stay/trips");
  await page.getByLabel("Confirmation code").fill("RZZZZZZZ");
  await page.getByLabel("Email you booked with").fill("nobody@example.com");
  await page.getByRole("button", { name: "Email me the link" }).click();
  await expect(page.getByText("Check your email.")).toBeVisible();
});

test("guest pages fit a phone and a bad token is handled @phone", async ({ page }) => {
  for (const path of ["/stay", "/stay/ridge-road-cabin", "/stay/trips"]) {
    await page.goto(path);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
  await page.goto("/stay/trips/not-a-real-token-aaaaaaaaaaaaaaaa");
  await expect(page.getByRole("heading", { name: "This trip link isn't valid" })).toBeVisible();
  await page.goto("/stay/checkout/not-a-real-token-aaaaaaaaaaaaaaaa");
  await expect(page.getByRole("heading", { name: "This checkout link isn't valid" })).toBeVisible();
});
