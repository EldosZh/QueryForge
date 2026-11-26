import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60000,
  use: {
    baseURL: process.env.E2E_BASE_URL || "http://localhost:3000",
    trace: "retain-on-failure",
    ...devices["Desktop Chrome"],
    ...(process.env.BROWSER_EXECUTABLE
      ? { launchOptions: { executablePath: process.env.BROWSER_EXECUTABLE } }
      : {}),
  },
  reporter: [["list"], ["html", { open: "never" }]],
});
