import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";

export interface TestAccount {
  name: string;
  email: string;
  password: string;
}

export async function registerTestAccount(
  page: Page
): Promise<TestAccount> {
  const account: TestAccount = {
    name: "E2E Test User",
    email: `e2e-${randomUUID()}@example.com`,
    password: "TestPassword123!",
  };

  await page.goto("/sign-up");

  await page.getByLabel("Full Name").fill(account.name);
  await page.getByLabel("Email Address").fill(account.email);
  await page.getByLabel("Password").fill(account.password);

  const form = page.locator("form");

  await form.getByRole("button", { name: "Sign Up" }).click();

  await expect(page).toHaveURL(/\/dashboard$/, {
    timeout: 15_000,
  });

  return account;
}
