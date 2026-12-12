import { test, expect } from "@playwright/test";

test("recruiter searches talent, downloads a CV, opens the application and filters the agenda", async ({
  page,
}) => {
  await page.goto("/?view=talents");
  await page.getByLabel("帳戶", { exact: true }).fill("lead");
  await page.getByLabel("密碼").fill("NorthPier-demo");
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await page.getByLabel("搜尋人才").fill("Morgan");
  await page.getByRole("button", { name: "搜尋", exact: true }).click();
  await page.getByRole("link", { name: "Morgan Lau", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Morgan Lau" })).toBeVisible();
  const downloaded = page.waitForEvent("download");
  await page.getByRole("link", { name: /下載履歷/ }).click();
  expect((await downloaded).suggestedFilename()).toBe("Morgan Lau - CV.pdf");
  await page.getByRole("link", { name: "Store manager", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Store manager", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "今日工作台" })
    .click();
  await page.getByLabel("工作類別").selectOption("start");
  await page.getByRole("button", { name: "篩選日程" }).click();
  await expect(page.locator(".schedule li").first()).toContainText("確認到職");
});
