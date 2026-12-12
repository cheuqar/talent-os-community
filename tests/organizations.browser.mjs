import { test, expect } from "@playwright/test";
import { existsSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { browserWorkspace } from "./browser-workspace.mjs";

test.use({ storageState: { cookies: [], origins: [] } });

test("a multi-organization installation waits for an explicit choice", async ({ page }) => {
  browserWorkspace().close();
  const workspace = process.env.TALENT_TEST_WORKSPACE;
  const registry = path.resolve("data", workspace, "organizations.json");
  const unselected = workspace + "-other";
  const profiles = [
    { id: "first", name: "First Agency", workspace: unselected },
    { id: "second", name: "Second Agency", workspace },
  ];
  await writeFile(registry, JSON.stringify(profiles), { flag: "wx" });
  try {
    const apiRequests = [];
    const errors = [];
    page.on("request", (req) => {
      if (new URL(req.url()).pathname.startsWith("/api/")) apiRequests.push(req.url());
    });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Choose an organization" })).toBeVisible();
    await expect(page.getByRole("link", { name: "First Agency" })).toHaveAttribute("href", "/org/first");
    await page.getByLabel("Language / 語言").selectOption("zh-HK");
    await expect(page.getByRole("heading", { name: "選擇機構" })).toBeVisible();
    await expect(page.getByLabel("Language / 語言")).toHaveValue("zh-HK");
    expect(apiRequests).toHaveLength(0);
    await page.getByRole("link", { name: "Second Agency" }).click();
    await expect(page).toHaveURL(/\/org\/second$/);
    await expect(page.getByRole("heading", { name: "登入招聘工作區" })).toBeVisible();
    expect(existsSync(path.join("data", unselected))).toBe(false);
    expect(errors).toEqual([]);

    await writeFile(registry, JSON.stringify([profiles[1]]));
    await page.goto("/");
    await expect(page).toHaveURL(/\/org\/second$/);
  } finally {
    await rm(registry);
  }
});
