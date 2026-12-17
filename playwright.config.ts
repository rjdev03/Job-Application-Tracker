import { defineConfig, devices } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";

const baseURL = "http://127.0.0.1:3100";

if (!existsSync(".env.local")) {
  throw new Error(".env.local is required for E2E authentication.");
}

if (!existsSync(".env.test")) {
  throw new Error(".env.test is required for E2E database isolation.");
}

const testEnv = readFileSync(".env.test", "utf8");

const databaseName = testEnv
  .match(/^\s*MONGODB_DB_NAME\s*=\s*(.+)\s*$/m)?.[1]
  ?.trim()
  .replace(/^["']|["']$/g, "");

if (databaseName !== "kanban_test") {
  throw new Error(
    `E2E tests must use kanban_test. Found ${databaseName ?? "undefined"}.`
  );
}

export default defineConfig({
  testDir: "./tests/e2e",

  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : 2,

  timeout: 45_000,

  expect: {
    timeout: 10_000,
  },

  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report", open: "never" }],
  ],

  outputDir: "test-results",

  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },

  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],

  webServer: {
    command: "node scripts/e2e-server.mjs",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
