import { test, expect } from "@playwright/test";
test("register, connect, browse, query, edit, save, history and diagram", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Create an account" }).click();
  await page.getByLabel("Email address").fill(`e2e-${Date.now()}@example.test`);
  await page
    .getByLabel("Password", { exact: true })
    .fill("long-e2e-testing-password");
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "New connection", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "New connection", exact: true })
    .click();
  await page.getByLabel("Connection name").fill("E2E sample");
  await page
    .getByLabel("Host", { exact: true })
    .fill(process.env.E2E_TARGET_HOST || "sample-db");
  await page
    .getByLabel("Port", { exact: true })
    .fill(process.env.E2E_TARGET_PORT || "5432");
  await page
    .getByLabel("Database", { exact: true })
    .fill(process.env.E2E_TARGET_DATABASE || "sample");
  await page
    .getByLabel("Username")
    .fill(process.env.E2E_TARGET_USER || "sample_writer");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.E2E_TARGET_PASSWORD || "local-writer-password");
  await page.getByLabel("Read-only connection").uncheck();
  await page
    .getByRole("button", { name: "Save connection", exact: true })
    .click();
  await page.getByRole("button", { name: /E2E sample/ }).click();
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByText("Database connection verified")).toBeVisible();
  await page
    .getByRole("button", { name: "Browse customers", exact: true })
    .click();
  await expect(
    page.getByRole("cell", { name: "Alex Rivera", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Run query", exact: false }).click();
  await expect(
    page.getByText("Query complete", { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole('columnheader',{name:'current_database',exact:true})).toBeVisible();
  await page
    .getByRole("button", { name: "Browse customers", exact: true })
    .click();
  await page.getByRole("button", { name: "Edit", exact: true }).first().click();
  const values = page.getByLabel("Record values as JSON");
  const row = JSON.parse(await values.inputValue());
  const originalName=row.name;
  row.name = 'E2E '+Date.now();
  await values.fill(JSON.stringify(row));
  await page.getByRole("button", { name: "Save record", exact: true }).click();
  await expect(
    page.getByRole("cell", { name: row.name, exact: true }),
  ).toBeVisible();
  await page.getByRole('row').filter({has:page.getByRole('cell',{name:row.name,exact:true})}).getByRole('button',{name:'Edit',exact:true}).click();
  row.name=originalName;
  await values.fill(JSON.stringify(row));await page.getByRole('button',{name:'Save record',exact:true}).click();
  await expect(page.getByRole('cell',{name:originalName,exact:true})).toBeVisible();

  // Saving has two prompts: name then optional folder.
  const handler = async (d: import("@playwright/test").Dialog) => {
    await d.accept("Testing");
  };
  page.on("dialog", handler);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Query saved", { exact: true })).toBeVisible();
  page.off("dialog", handler);
  await page
    .getByRole("button", { name: "Query history", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Query history", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("[SQL recording disabled]", { exact: true }).first(),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Relationships", exact: true })
    .click();
  await expect(page.locator(".react-flow__node").first()).toBeVisible();
  await expect(page.locator(".react-flow__edge").first()).toBeVisible();
});
test("unauthenticated users see sign in", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Welcome back" }),
  ).toBeVisible();
  await expect(page.getByLabel("Email address")).toBeVisible();
});
