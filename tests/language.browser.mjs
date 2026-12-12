import { test, expect } from "@playwright/test";
test.use({ storageState: { cookies: [], origins: [] } });

test("a new visitor gets English; the same signed-in page can switch to Traditional Chinese and back", async ({
  page,
}) => {
  await page.goto("/?view=today");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(
    page.getByRole("heading", { name: "Sign in to your workspace" }),
  ).toBeVisible();
  await page.getByLabel("Account", { exact: true }).fill("lead");
  await page.getByLabel("Password", { exact: true }).fill("incorrect");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText(
    "Incorrect account or password.",
  );
  await page.getByLabel("Password", { exact: true }).fill("NorthPier-demo");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Daily desk", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Talent directory" })
    .click();
  await page.getByLabel("Search talent").fill("Morgan");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("link", { name: "Morgan Lau", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Applications & history" }),
  ).toBeVisible();
  await expect(page.getByText(/Eight years in retail/).first()).toBeVisible();
  const path = page.url();
  await page.getByLabel("Language / 語言").selectOption("zh-HK");
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-HK");
  await expect(
    page.getByRole("heading", { name: "職位申請及歷程" }),
  ).toBeVisible();
  expect(page.url()).toBe(path);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "履歷摘要", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Language / 語言").selectOption("en");
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Interviews", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Interviews", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Recruiter assistant" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Recruiter assistant" }),
  ).toBeVisible();
});
