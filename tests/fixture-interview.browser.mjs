import { test, expect } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

test("the North Pier interview plays and a local citation reopens Morgan's handover", async ({
  page,
}) => {
  const actions = [];
  page.on("request", (req) => {
    if (req.method() === "POST" && req.url().includes("/api/assistant"))
      actions.push(req.postDataJSON().action);
  });

  await page.goto("/");
  await page.getByLabel("Account", { exact: true }).fill("lead");
  await page.getByLabel("Password", { exact: true }).fill("NorthPier-demo");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Interviews", exact: true })
    .click();
  await page
    .getByRole("link", { name: /Morgan Lau.*Opening shift handover/ })
    .click();
  await expect(page.getByText("Reviewed", { exact: true })).toBeVisible();
  await expect(page.locator(".iv-player")).toContainText("Ching Lam · Account lead");
  await expect(page.locator(".iv-transcript-head")).toContainText(
    "Imported transcript · Version 1 · Reviewed by Ching Lam · Account lead",
  );
  await expect(
    page.getByRole("button", { name: "Edit and review" }),
  ).toBeVisible();
  const player = page.getByLabel("Play interview recording");
  await expect
    .poll(() => player.evaluate((el) => Math.round(el.duration)))
    .toBe(24);
  await page.getByRole("button", { name: "Play segment 4 from 00:14" }).click();
  await expect
    .poll(() => player.evaluate((el) => !el.paused && el.currentTime > 14))
    .toBe(true);
  await expect(page.locator(".iv-lines [aria-current=true]")).toContainText(
    "I put both names on a checklist.",
  );

  await page
    .getByRole("link", { name: "Interview debrief and follow-up" })
    .click();
  await page.getByRole("button", { name: "Preview evidence" }).click();
  await expect(page.locator("#assist-A3")).toContainText("a spare register");
  const handover = page.locator("#assist-A5");
  await expect(handover).toContainText("Then she signed next to each name.");
  await expect(page.locator(".assist-source")).toHaveCount(2);
  const citation = handover.getByRole("link", {
    name: "0:14 · Opening shift handover · Morgan Lau · v1 ↗",
  });
  const opened = page.context().waitForEvent("page");
  await citation.click();
  const replay = await opened;
  await expect(replay).toHaveURL(/view=interviews&.*t=14&revision=1/);
  await expect(replay.locator(".iv-lines [aria-current=true]")).toContainText(
    "I put both names on a checklist.",
  );
  await expect
    .poll(() => replay.locator("audio").evaluate((el) => el.currentTime))
    .toBe(14);
  expect(actions).toEqual(["preview"]);
});
