import { test, expect } from "@playwright/test";
import { history, project } from "../lib/timeline.mjs";
import { browserWorkspace } from "./browser-workspace.mjs";

test("a recruiter opens a call sheet from a vacancy and a specific follow-up in both interface languages", async ({
  page,
  baseURL,
}) => {
  const db = browserWorkspace();
  let opening, task;
  try {
    opening = db
      .prepare("SELECT id FROM openings WHERE ref=?")
      .get("NPR-101").id;
    task = Object.values(project(history(db, opening)).tasks).find(
      (item) => !item.done && item.party === "client",
    );
    expect(task).toBeTruthy();
  } finally {
    db.close();
  }

  const actions = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/api/assistant"
    )
      actions.push(request.postDataJSON().action);
  });
  await page
    .context()
    .addCookies([{ url: baseURL, name: "talent_language", value: "en" }]);
  const login = await page.request.post("/api/workspace", {
    data: { action: "login", user: "lead", password: "NorthPier-demo" },
  });
  expect(login.ok()).toBe(true);
  await page.goto("/?view=opening&id=" + opening);
  await page
    .getByRole("link", { name: "Prepare client intake", exact: true })
    .click();
  await expect(page).toHaveURL(/workflow=client-intake/);
  await page
    .getByRole("button", { name: "Preview evidence", exact: true })
    .click();
  await expect(page.locator("#assist-J1")).toContainText("負責編更、訓練及開幕準備");
  await expect(page.locator("#assist-J1")).not.toContainText("Store manager");
  await expect(page.locator("#assist-J2")).toContainText(
    "The fixed target is 2 seats",
  );
  await expect(page.locator("#assist-J3")).toContainText("next action");
  await expect(page.locator("#assist-A1")).toHaveCount(0);
  expect(actions).toEqual(["preview"]);

  await page
    .context()
    .addCookies([{ url: baseURL, name: "talent_language", value: "zh-HK" }]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?view=followup&id=" + opening + "&task=" + task.id);
  await page.getByRole("link", { name: "準備這次跟進", exact: true }).click();
  await expect(page).toHaveURL(/workflow=placement-check-in/);
  await page.getByRole("button", { name: "預覽本機資料" }).click();
  await expect(page.locator("#assist-J1")).toContainText("客戶跟進");
  await expect(page.locator("#assist-J1")).toContainText(task.due);
  await expect(page.locator("#assist-J2")).toContainText("到職日期");
  await expect(page.locator("#assist-J3")).toHaveCount(0);
  await expect(page.locator("#assist-A1")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  expect(actions).toEqual(["preview", "preview"]);
});
