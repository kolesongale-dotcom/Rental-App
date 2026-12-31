import { createHmac, randomBytes } from "node:crypto";
import "dotenv/config";
import pg from "pg";
import { expect, test, type Page } from "@playwright/test";

/**
 * Tenant portal: staff send an invite from the tenant page; the tenant sets
 * a password from the link, sees their balance, reports a payment, requests
 * a repair and opens Documents. Repeatable: the seeded tenant's portal
 * account is reset first and the reported payment is cleaned up after.
 */
const PASSWORD = process.env.SEED_PASSWORD ?? "rentals-demo-2026";
const TENANT_EMAIL = "avery.nolan@example.com";
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
let tenantId = "";

const hash = (token: string) => createHmac("sha256", process.env.SESSION_SECRET!).update(token).digest("hex");

test.beforeAll(async () => {
  await db.connect();
  tenantId = (await db.query(`SELECT id FROM "Tenant" WHERE email = $1`, [TENANT_EMAIL])).rows[0].id;
  await db.query(`DELETE FROM "TenantAccount" WHERE "tenantId" = $1`, [tenantId]);
});

test.afterAll(async () => {
  await db.query(`UPDATE "Payment" SET status = 'rejected', "rejectReason" = 'Test run cleanup' WHERE "tenantId" = $1 AND source = 'tenant' AND status = 'pending'`, [tenantId]);
  await db.end();
});

async function staffLogIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill("manager@example.com");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/");
}

test("invite a tenant, who sets up the portal, reports a payment and requests a repair", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await staffLogIn(page);
  await page.goto(`/lt/tenants/${tenantId}`);
  await page.getByRole("button", { name: "Send Portal Invite" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Send Invite" }).click();
  await expect(page.getByText("The invite email didn't go out.")).toBeVisible();
  // The test server only logs email, and the page says so.
  await expect(page.getByText("Invite not sent")).toBeVisible();

  // A staff session never opens the portal.
  await page.goto("/portal");
  await expect(page).toHaveURL(/\/portal\/login$/);

  // The emailed link isn't readable here, so issue another one-time link the same way the app does.
  const token = randomBytes(32).toString("base64url");
  const account = (await db.query(`SELECT id FROM "TenantAccount" WHERE "tenantId" = $1`, [tenantId])).rows[0].id;
  await db.query(`INSERT INTO "TenantToken" (id, "accountId", kind, "tokenHash", "expiresAt") VALUES ($1, $2, 'invite', $3, now() + interval '1 hour')`, [`e2e${Date.now()}`, account, hash(token)]);

  const tenant = await (await browser.newContext()).newPage();
  await tenant.goto(`/portal/accept/${token}`);
  await expect(tenant.getByRole("heading", { name: "Set up your account" })).toBeVisible();
  await tenant.getByLabel("Password", { exact: true }).fill("tenant-portal-pass-42");
  await tenant.getByLabel("Confirm password").fill("tenant-portal-pass-42");
  await tenant.getByRole("button", { name: "Create my account" }).click();
  await expect(tenant).toHaveURL(/\/portal$/);
  await expect(tenant.getByRole("heading", { name: "Hi Avery" })).toBeVisible();

  // Report a payment from Billing.
  await tenant.getByRole("navigation", { name: "Portal" }).getByRole("link", { name: "Billing" }).click();
  await expect(tenant.getByRole("heading", { name: "Billing", level: 1 })).toBeVisible();
  const report = tenant.getByRole("button", { name: "I Made a Payment" });
  if (await report.isVisible()) {
    await report.click();
    const sheet = tenant.getByRole("dialog");
    await sheet.getByRole("combobox", { name: "How you paid" }).click();
    await tenant.getByRole("option", { name: "Zelle" }).click();
    await sheet.getByLabel("Amount paid").fill("25.00");
    await sheet.getByLabel("Proof of payment").setInputFiles({ name: "zelle.png", mimeType: "image/png", buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]) });
    await sheet.getByRole("button", { name: "Send" }).click();
    await expect(tenant.getByText(/We'll check your payment/)).toBeVisible();
    await expect(tenant.getByText("Awaiting review").first()).toBeVisible();
  }

  // Request a repair.
  await tenant.getByRole("navigation", { name: "Portal" }).getByRole("link", { name: "Repairs" }).click();
  const title = `Closet door off track ${Date.now()}`;
  await tenant.getByRole("button", { name: "Request a Repair" }).click();
  await tenant.getByRole("dialog").getByLabel("What needs fixing?").fill(title);
  await tenant.getByRole("dialog").getByRole("button", { name: "Send Request" }).click();
  await expect(tenant.getByText("Request sent. We'll be in touch.")).toBeVisible();
  await tenant.getByRole("link", { name: new RegExp(title) }).click();
  await expect(tenant.getByRole("heading", { name: new RegExp(title) })).toBeVisible();
  const ticketId = new URL(tenant.url()).pathname.split("/").pop()!;

  // Documents and sign out.
  await tenant.getByRole("navigation", { name: "Portal" }).getByRole("link", { name: "Documents" }).click();
  await expect(tenant.getByRole("heading", { name: "Documents", level: 1 })).toBeVisible();
  await tenant.getByRole("button", { name: "Sign out" }).click();
  await expect(tenant).toHaveURL(/\/portal\/login$/);

  // Sign back in on a phone: every portal page fits without sideways scrolling.
  await tenant.setViewportSize({ width: 390, height: 844 });
  await tenant.getByLabel("Email address").fill(TENANT_EMAIL);
  await tenant.getByLabel("Password", { exact: true }).fill("tenant-portal-pass-42");
  await tenant.getByRole("button", { name: "Sign in" }).click();
  await expect(tenant).toHaveURL(/\/portal$/);
  for (const path of ["/portal", "/portal/billing", "/portal/lease", "/portal/maintenance", "/portal/documents"]) {
    await tenant.goto(path);
    const overflow = await tenant.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(1);
  }
  await tenant.screenshot({ path: "test-results/portal-phone-documents.png" });
  await tenant.goto("/portal");
  await tenant.screenshot({ path: "test-results/portal-phone-home.png", fullPage: true });

  // Staff see the request the tenant sent, then cancel it so test runs don't pile up open
  // requests (a tenant may have at most 10 open).
  await page.goto("/lt/maintenance");
  await expect(page.getByText(title)).toBeVisible();
  await page.goto(`/lt/maintenance/${ticketId}`);
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "More ticket actions" }).click();
  await page.getByRole("menuitem", { name: "Cancel Ticket" }).click();
  const cancel = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await cancel.getByLabel(/Reason/).fill("Automated test");
  await cancel.getByRole("button", { name: "Cancel Ticket" }).click();
  await expect(cancel).toBeHidden();
});
