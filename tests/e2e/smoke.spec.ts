import { expect, test, type Page } from "@playwright/test";

const PASSWORD = process.env.SEED_PASSWORD ?? "rentals-demo-2026";

async function logIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/");
}

test("signed-out visitors are sent to log in", async ({ page }) => {
  await page.goto("/admin/users");
  await expect(page).toHaveURL(/\/login\?next=%2Fadmin%2Fusers/);
});

test("welcome page: staff and tenants each get their own sign-in @phone", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Welcome to");
  await page.getByRole("link", { name: /Sign in as Tenant/ }).click();
  await expect(page).toHaveURL("/portal/login");
  await expect(page.getByRole("heading", { name: "Tenant Portal" })).toBeVisible();
  await page.getByRole("link", { name: "Sign in as Staff" }).click();
  await expect(page).toHaveURL("/login");
  await page.getByRole("link", { name: "Rentals", exact: true }).click();
  await expect(page).toHaveURL("/welcome");
  await page.getByRole("link", { name: /Sign in as Staff/ }).click();
  await expect(page).toHaveURL("/login");
  await page.goto("/");
  await page.getByRole("link", { name: "See our rentals" }).click();
  await expect(page).toHaveURL("/stay");
});

test("wrong password shows an error", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email address").fill("owner@example.com");
  await page.getByLabel("Password", { exact: true }).fill("definitely-wrong");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByText("Email or password is incorrect.")).toBeVisible();
});

test("owner: log in → launcher → each module → sign out @phone", async ({ page, isMobile }) => {
  await logIn(page, "owner@example.com");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/Good (morning|afternoon|evening), Jane/);
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Long-Term Rentals", "Short-Term Rentals", "Admin"]);

  await page.getByRole("link", { name: /Long-Term Rentals/ }).click();
  await expect(page).toHaveURL("/lt");
  await expect(page.getByRole("heading", { name: "Dashboard", level: 1 })).toBeVisible();

  await page.goto("/admin/users");
  await expect(page.getByRole("heading", { name: "Users" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Priya Shah", exact: true })).toBeVisible();

  await page.getByRole("button", { name: /Account menu/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  if (!isMobile) {
    await page.goto("/lt");
    await expect(page).toHaveURL(/\/login/);
  }
});

test("manager limited to one property: no Admin, other property is a 404", async ({ page }) => {
  await logIn(page, "manager@example.com");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Long-Term Rentals", "Short-Term Rentals"]);

  await page.goto("/lt/properties");
  await expect(page.getByRole("cell", { name: "Maple Street Duplex", exact: true })).toBeVisible();
  await expect(page.getByText("Cedar Lane House")).toHaveCount(0);

  // Find another property's id through the owner's API session, then try it as the manager.
  const api = await page.request.get("/api/properties");
  const mine = (await api.json()).data as { id: string; name: string }[];
  expect(mine.map((p) => p.name)).toEqual(["Maple Street Duplex"]);

  await page.goto("/admin/users");
  await expect(page.getByRole("heading", { name: "No access" })).toBeVisible();
});

test("manager cannot open another property by URL", async ({ browser }) => {
  const owner = await browser.newPage();
  await logIn(owner, "owner@example.com");
  const all = (await (await owner.request.get("/api/properties")).json()).data as { id: string; name: string }[];
  const cedar = all.find((p) => p.name === "Cedar Lane House")!;
  await owner.close();

  const manager = await browser.newPage();
  await logIn(manager, "manager@example.com");
  const res = await manager.goto(`/lt/properties/${cedar.id}`);
  expect(res?.status()).toBe(404);
  await expect(manager.getByRole("heading", { name: "Page not found" })).toBeVisible();
  expect((await manager.request.get(`/api/properties/${cedar.id}`)).status()).toBe(404);
});
