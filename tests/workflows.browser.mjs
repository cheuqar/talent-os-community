import { test, expect } from "@playwright/test";
import { join } from "node:path";
const date = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Hong_Kong",
}).format(new Date());
async function login(page, id) {
  await page.goto("/");
  await page.getByLabel("帳戶", { exact: true }).fill(id);
  await page.getByLabel("密碼").fill("NorthPier-demo");
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "客戶與職位", exact: true }),
  ).toBeVisible();
}
const link = (p, n) => p.getByRole("link", { name: n, exact: true });
const button = (p, n) => p.getByRole("button", { name: n, exact: true });
const panel = (p, t) =>
  p
    .locator("details")
    .filter({ has: p.locator("summary", { hasText: t }) })
    .first();
async function open(p, t) {
  const box = panel(p, t);
  await box.locator(":scope > summary").click();
  return box;
}
async function shot(p, file) {
  if (process.env.TALENT_REVIEW_DIR)
    await p.screenshot({ path: join(process.env.TALENT_REVIEW_DIR, file) });
}
test("manager follows named drilldowns and report filters; no private IDs needed", async ({
  page,
}) => {
  await login(page, "lead");
  await expect(page.locator(".metrics strong")).toHaveText([
    "13",
    "4",
    "3",
    "6",
    "0",
  ]);
  await shot(page, "客戶組合.png");
  await page.getByRole("link", { name: /North Pier Retail.*查看客戶/ }).click();
  await link(page, "Autumn Expansion").click();
  await expect(page.locator(".metrics strong")).toHaveText([
    "12",
    "4",
    "3",
    "5",
    "0",
  ]);
  await link(page, "Sales associate").click();
  await expect(
    page.getByRole("heading", { name: "Sales associate" }),
  ).toBeVisible();
  await page
    .locator(".crumb")
    .getByRole("link", { name: "Autumn Expansion" })
    .click();
  await page
    .locator(".crumb")
    .getByRole("link", { name: "North Pier Retail" })
    .click();
  await expect(
    page.getByRole("heading", { name: "North Pier Retail", exact: true }),
  ).toBeVisible();
  await link(page, "招聘報表").click();
  await page
    .getByLabel("開始日期（包括）")
    .fill(new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
  await page
    .getByLabel("客戶", { exact: true })
    .selectOption({ label: "North Pier Retail · NPR" });
  await page.getByLabel("招聘批次").selectOption({
    label: "North Pier Retail · NPR / Autumn Expansion · AE-26",
  });
  await button(page, "檢視報表").click();
  await expect(page.locator(".metrics strong")).toHaveText([
    "12",
    "4",
    "3",
    "5",
    "0",
  ]);
  await expect(
    page.getByRole("heading", { name: "期間實際到職 · 4" }),
  ).toBeVisible();
  await shot(page, "批次報表.png");
});
test("manager creates, links and moves a role; issues an offer and confirms a start through the UI", async ({
  page,
}) => {
  await login(page, "lead");
  await page.getByRole("link", { name: /North Pier Retail.*查看客戶/ }).click();
  await link(page, "新增職位").click();
  await page.getByLabel("職位名稱").fill("Showroom liaison");
  await page.getByLabel("客戶職位編號").fill("SHOW-42");
  await button(page, "預覽接單").click();
  await button(page, "確認提交已選項目").click();
  await link(page, "開啟職位").click();
  const original = page.url();
  await link(page, "North Pier Retail").click();
  await link(page, "新增職位").click();
  await page.getByLabel("職位名稱").fill("Showroom liaison");
  await page.getByLabel("客戶職位編號").fill("SHOW-42");
  const dupe = await open(page, "處理相同客戶職位編號");
  await dupe
    .getByLabel("連結至已有職位")
    .selectOption({ label: "Showroom liaison · SHOW-42" });
  await button(page, "預覽接單").click();
  await button(page, "確認提交已選項目").click();
  await link(page, "開啟職位").click();
  await expect(page).toHaveURL(original);
  await link(page, "North Pier Retail").click();
  await link(page, "Autumn Expansion").click();
  const attach = await open(page, "加入已有職位");
  await attach
    .getByLabel("選擇職位")
    .selectOption({ label: "Showroom liaison · SHOW-42" });
  await button(attach, "預覽調動").click();
  await attach.getByLabel("原因").fill("已批准合併招聘");
  await button(attach, "確認加入批次").click();
  await link(page, "Showroom liaison").click();
  await expect(page).toHaveURL(original);
  const add = await open(page, "新增候選人或重開申請");
  await add.getByLabel("新候選人姓名").fill("虛構人選 丁");
  await button(add, "建立申請").click();
  const offer = await open(page, "批准及發出聘書版本");
  await offer.getByLabel("預計到職日期").fill(date);
  await offer.getByLabel("聘書到期日").fill(date);
  await offer.getByLabel("核准條款摘要").fill("示範全職職位");
  await button(offer, "批准及發出").click();
  await button(page, "確認已接受並預留席位").click();
  await expect(page.locator(".brief")).toContainText("0 / 1");
  await button(page, "安置與跟進").click();
  const placement = await open(page, "處理待到職安置");
  await button(placement, "確認到職").click();
  await expect(page.locator(".brief")).toContainText("1 / 0");
  await button(page, "席位與批次").click();
  const move = await open(page, "調動招聘批次");
  await move.getByLabel("新的分類").selectOption({ label: "獨立職位" });
  await button(move, "預覽調動").click();
  await move.getByLabel("原因").fill("單獨跟進");
  await button(move, "確認調動").click();
  await expect(page.locator(".crumb")).not.toContainText("Autumn Expansion");
  await button(page, "變更紀錄").click();
  await expect(page.locator(".ledger")).toContainText("確認到職");
});
test("scoped mobile and keyboard workflow, unauthorized reads and writes", async ({
  page,
  request,
}) => {
  expect((await request.get("/api/workspace?view=list")).status()).toBe(401);
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "sales");
  await expect(page.locator(".metrics strong")).toHaveText([
    "8",
    "3",
    "2",
    "3",
    "0",
  ]);
  await expect(page.locator("body")).not.toContainText("Store manager");
  const search = page.getByLabel("搜尋客戶或職位");
  await search.fill("NPR-102");
  await search.press("Enter");
  const target = link(page, "Sales associate");
  await target.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("heading", { name: "Sales associate" }),
  ).toBeVisible();
  const opening = new URL(page.url()).searchParams.get("id");
  await shot(page, "手機職位.png");
  await page.goBack();
  await expect(search).toHaveValue("NPR-102");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await button(page, "登出").click();
  await login(page, "audit");
  const res = await page.request.post("/api/workspace", {
    data: {
      action: "command",
      id: "auditor-write",
      op: "status",
      target: opening,
      payload: { status: "closed", reason: "test" },
    },
  });
  expect(res.status()).toBe(403);
});

test("manager creates an empty client and batch, previews partial intake and hands over by name", async ({
  page,
}) => {
  await login(page, "lead");
  await link(page, "客戶管理").click();
  const create = await open(page, "新增客戶");
  await create.getByLabel("客戶名稱").fill("Fictional Harbour");
  await button(create, "建立客戶").click();
  const batch = await open(page, "新增招聘批次");
  await batch.getByLabel("批次名稱").fill("Harbour wave");
  await button(batch, "建立批次").click();
  await link(page, "新增職位").click();
  await page.getByLabel("職位名稱").fill("Dispatcher");
  await button(page, "加入另一職位").click();
  await button(page, "預覽接單").click();
  await expect(
    page.locator("fieldset").nth(1).getByRole("alert"),
  ).toContainText("職位名稱");
  await button(page, "確認提交已選項目").click();
  await expect(link(page, "開啟職位")).toHaveCount(1);
  await page.getByLabel("職位名稱").nth(1).fill("Planner");
  await button(page, "預覽接單").click();
  await button(page, "確認提交已選項目").click();
  await expect(link(page, "開啟職位")).toHaveCount(2);
  await link(page, "客戶與職位").first().click();
  await page.getByLabel("搜尋客戶或職位").fill("NPR-102");
  await button(page, "搜尋").click();
  const handover = await open(page, "交接所選職位");
  await handover.getByLabel("Sales associate · NPR-102").check();
  await button(handover, "預覽交接").click();
  await handover
    .getByLabel("接手負責人")
    .selectOption({ label: "周澄 · 招聘顧問" });
  await handover.getByLabel("交接原因").fill("虛構輪班交接");
  await button(handover, "確認交接所選職位").click();
  await expect(page.locator("tbody tr")).toContainText("周澄 · 招聘顧問");
});
