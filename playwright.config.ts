import { defineConfig, devices } from "@playwright/test";

/**
 * Smoke tests against a running app with the demo seed
 * (`npm run dev` locally, or `docker compose up`). BASE_URL overrides the target.
 */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  retries: 0,
  reporter: [["list"]],
  use: { baseURL: process.env.BASE_URL ?? "http://localhost:3100", trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] }, grep: /@phone/ },
  ],
});
