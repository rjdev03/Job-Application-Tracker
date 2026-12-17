import { test, expect, type Page } from "@playwright/test";
import { registerTestAccount } from "./helpers";

async function createTestApplication(page: Page) {
  await registerTestAccount(page);

  await page.getByRole("button", { name: "Add Job" }).first().click();

  const dialog = page.getByRole("dialog");

  await dialog.getByLabel("Company *").fill("Acme Technologies");
  await dialog.getByLabel("Position *").fill("Software Engineer");
  await dialog.getByLabel("Location").fill("Hyderabad");
  await dialog.getByLabel("Salary").fill("12 LPA");

  await dialog.getByLabel("Job URL").fill(
    "https://example.com/jobs/software-engineer"
  );

  await dialog.getByLabel("Tags (comma separated)").fill(
    "React, TypeScript, Next.js"
  );

  await dialog.getByLabel("Description").fill("E2E test application");
  await dialog.getByLabel("Notes").fill("Created through Playwright");

  await dialog.getByRole("button", {
    name: "Add Application",
  }).click();

  await expect(dialog).not.toBeVisible();

  await expect(
    page.getByText("Software Engineer", { exact: true })
  ).toBeVisible();
}

async function openApplicationMenu(page: Page) {
  const applicationCard = page
    .getByTestId("job-application-card")
    .filter({
      has: page.getByRole("heading", {
        name: "Software Engineer",
        exact: true,
      }),
    });

  await expect(applicationCard).toHaveCount(1);

  await applicationCard
    .getByRole("button", { name: "Application actions" })
    .click();
}

test.describe("Job applications", () => {
  test("user can create an application and retain it after reload", async ({
    page,
  }) => {
    await createTestApplication(page);

    await expect(
      page.getByText("Acme Technologies", { exact: true })
    ).toBeVisible();

    await page.reload();

    await expect(
      page.getByText("Software Engineer", { exact: true })
    ).toBeVisible();

    await expect(
      page.getByText("Acme Technologies", { exact: true })
    ).toBeVisible();

    await expect(page.getByText("Hyderabad")).toBeVisible();
    await expect(page.getByText("12 LPA")).toBeVisible();
    await expect(page.getByText("React", { exact: true })).toBeVisible();
  });

  test("user can edit an application and retain changes after reload", async ({
    page,
  }) => {
    await createTestApplication(page);

    await openApplicationMenu(page);

    await page.getByRole("menuitem", {
      name: "Edit Application",
    }).click();

    const dialog = page.getByRole("dialog");

    await expect(dialog).toBeVisible();

    await dialog.getByLabel("Company *").fill("Acme Updated");
    await dialog.getByLabel("Position *").fill("Senior Software Engineer");
    await dialog.getByLabel("Location").fill("Bengaluru");

    await dialog.getByRole("button", {
      name: "Save Changes",
    }).click();

    await expect(dialog).not.toBeVisible();

    await expect(
      page.getByText("Senior Software Engineer", { exact: true })
    ).toBeVisible();

    await page.reload();

    await expect(
      page.getByText("Acme Updated", { exact: true })
    ).toBeVisible();

    await expect(
      page.getByText("Senior Software Engineer", { exact: true })
    ).toBeVisible();

    await expect(page.getByText("Bengaluru")).toBeVisible();
  });

  test("user can move an application to another column", async ({
    page,
  }) => {
    await createTestApplication(page);

    await openApplicationMenu(page);

    await page.getByRole("menuitem", {
      name: "Move to Applied",
    }).click();

    await expect(
      page.getByText("Application moved!", { exact: true })
    ).toBeVisible();

    await page.reload();

    await expect(
      page.getByText("Software Engineer", { exact: true })
    ).toBeVisible();

    await openApplicationMenu(page);

    // The card is now in Applied, so it can be moved back to Wish List.
    await expect(
      page.getByRole("menuitem", { name: "Move to Wish List" })
    ).toBeVisible();

    await expect(
      page.getByRole("menuitem", { name: "Move to Applied" })
    ).toHaveCount(0);
  });

  test("user can delete an application permanently", async ({ page }) => {
    await createTestApplication(page);

    page.on("dialog", async (dialog) => {
      await dialog.accept();
    });

    await openApplicationMenu(page);

    await page.getByRole("menuitem", {
      name: "Delete",
    }).click();

    await expect(
      page.getByText("Application removed", { exact: true })
    ).toBeVisible();

    // The component does not optimistically remove the card.
    // Reload to verify the persisted server-side deletion.
    await page.reload();

    await expect(
      page.getByTestId("job-application-card")
    ).toHaveCount(0);

    await expect(
      page.getByText("Acme Technologies", { exact: true })
    ).toHaveCount(0);
  });
});
