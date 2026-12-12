import { browserWorkspace } from "./browser-workspace.mjs";
import { test, expect } from "@playwright/test";
import { addUser, uid } from "../lib/store.mjs";
import { grant } from "../lib/scope.mjs";
import { command } from "../lib/commands.mjs";
import { history, project } from "../lib/timeline.mjs";

const password = "fictional-local-account";
let manager,
  reader,
  handler,
  client,
  clientTwo,
  batch,
  batchTwo,
  role,
  roleTwo,
  hidden,
  cancelledRole,
  lab;
test.beforeAll(() => {
  const db = browserWorkspace();
  const write = (op, target, payload) =>
    command(db, "lead", {
      id: uid("cmd"),
      op,
      target,
      payload,
      version: db.prepare("SELECT version FROM openings WHERE id=?").get(target)
        ?.version,
    });
  const state = (id) => project(history(db, id));
  manager = uid("manager");
  reader = uid("reader");
  handler = uid("handler");
  for (const [id, name] of [
    [manager, "Batch consultant"],
    [reader, "Review consultant"],
    [handler, "Placement consultant"],
  ])
    addUser(db, id, name, password);
  client = write("client", "workspace", { name: "Twin account", ref: "TC" }).id;
  clientTwo = write("client", "workspace", { name: "Twin account" }).id;
  const wave = (c) =>
    write("batch", c, {
      name: "Shared wave",
      ref: "W-7",
      brief: "Private batch brief",
      coordinator: "Fictional client contact",
    }).id;
  batch = wave(client);
  batchTwo = wave(clientTwo);
  function opening(c, b, title, ref, mode = "fixed", target = 2) {
    return write("intake", c, {
      line: uid("line"),
      request: "browser",
      title,
      ref,
      mode,
      target,
      batch: b,
      owner: "lead",
      restricted: true,
      grantCreator: true,
    }).id;
  }
  role = opening(client, batch, "Team adviser", "JOB-A");
  roleTwo = opening(clientTwo, batchTwo, "Team adviser", "JOB-B");
  hidden = opening(client, batch, "Private sibling", "SECRET");
  lab = opening(client, batch, "Allocation history", "HISTORY");
  function issue(o, name) {
    write("application", o, { name });
    const cycle = Object.keys(state(o).cycles).at(-1);
    write("issue", o, {
      cycle,
      planned: "2030-10-01",
      expires: "2099-01-01",
      terms: "Approved",
    });
    return Object.keys(state(o).offers).at(-1);
  }
  for (const name of ["Jun Example", "May Example"])
    write("accept", role, { offer: issue(role, name) });
  grant(db, handler, "opening", role, "manage");
  write("owner", role, { owner: handler, reason: "Contact coverage" });
  write("capacity", lab, {
    mode: "rolling",
    retire: Object.keys(state(lab).seats),
    reason: "Rolling hiring",
  });
  issue(lab, "New starter");
  cancelledRole = opening(
    client,
    batch,
    "Cancelled mandate",
    "CANCEL",
    "fixed",
    1,
  );
  write("accept", cancelledRole, {
    offer: issue(cancelledRole, "Former hire"),
  });
  const former = Object.keys(state(cancelledRole).placements)[0];
  write("confirm", cancelledRole, { placement: former });
  write("depart", cancelledRole, { placement: former, reason: "Departure" });
  issue(cancelledRole, "New mandate hire");
  grant(db, manager, "client", client, "label");
  grant(db, manager, "batch", batch, "manage");
  grant(db, reader, "client", client, "label");
  grant(db, reader, "batch", batch, "label");
  db.close();
});
async function login(page, id, pw = password) {
  await page.goto("/");
  await page.getByLabel("帳戶", { exact: true }).fill(id);
  await page.getByLabel("密碼").fill(pw);
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "客戶與職位", exact: true }),
  ).toBeVisible();
}
const api = async (page, view, params = {}) =>
  await (
    await page.request.get(
      "/api/workspace?" + new URLSearchParams({ view, ...params }),
    )
  ).json();
const button = (p, name) => p.getByRole("button", { name, exact: true });
const link = (p, name) => p.getByRole("link", { name, exact: true });

test("label, read and manage return separate HTTP fields; delegated intake commits permitted lines", async ({
  page,
}) => {
  await login(page, reader);
  for (const [view, id] of [
    ["client", client],
    ["batch", batch],
  ]) {
    expect(Object.keys(await api(page, view, { id })).sort()).toEqual([
      "id",
      "name",
      "ref",
    ]);
    await page.goto("/?" + new URLSearchParams({ view, id }));
    await expect(link(page, "新增職位")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("Private batch brief");
  }
  const db = browserWorkspace();
  grant(db, reader, "client", client, "read");
  db.close();
  expect((await api(page, "client", { id: client })).canWrite).toBe(false);
  expect((await api(page, "batch", { id: batch })).brief).toBe(
    "Private batch brief",
  );
  await page.reload();
  await expect(
    page.getByText("Private batch brief", { exact: true }),
  ).toBeVisible();
  await button(page, "登出").click();
  await expect(
    page.getByRole("heading", { name: "登入招聘工作區" }),
  ).toBeVisible();
  await login(page, manager);
  await page.goto("/?" + new URLSearchParams({ view: "batch", id: batch }));
  await link(page, "新增職位").click();
  await expect(page.getByLabel("招聘批次").locator("option")).toHaveCount(1);
  await page.getByLabel("職位名稱").fill("Delegated first");
  await button(page, "加入另一職位").click();
  await button(page, "預覽接單").click();
  await expect(page.locator("fieldset").nth(1)).toContainText("請填寫職位名稱");
  expect((await api(page, "list")).total).toBe(0);
  await button(page, "確認提交已選項目").click();
  await expect(link(page, "開啟職位")).toHaveCount(1);
  const original = await link(page, "開啟職位").getAttribute("href");
  await page.getByLabel("職位名稱").nth(1).fill("Delegated second");
  await button(page, "預覽接單").click();
  await button(page, "確認提交已選項目").click();
  await expect(link(page, "開啟職位")).toHaveCount(2);
  expect(await link(page, "開啟職位").first().getAttribute("href")).toBe(
    original,
  );
  await link(page, "開啟職位").first().click();
  await expect(
    page.getByRole("heading", { name: "Delegated first" }),
  ).toBeVisible();
  expect((await api(page, "list")).total).toBe(2);
  expect(
    (
      await page.request.get("/api/workspace?view=opening&id=" + hidden)
    ).status(),
  ).toBe(403);
  for (const action of ["preview", "intake"]) {
    const response = await page.request.post("/api/workspace", {
      data: {
        action,
        client,
        request: "denied",
        lines: [null, batchTwo].map((b, i) => ({
          line: "row" + i,
          title: "Outside",
          owner: manager,
          batch: b,
          mode: "fixed",
          target: 1,
        })),
      },
    });
    expect((await response.json()).map((x) => x.outcome)).toEqual([
      "invalid",
      "invalid",
    ]);
  }
});

test("same-name clients and batches have distinguishable management links and report drilldowns", async ({
  page,
}) => {
  await login(page, "lead", "NorthPier-demo");
  await link(page, "客戶管理").click();
  await page.getByLabel("搜尋可管理的客戶或批次").fill("Shared wave");
  const managed = page.locator("main a").filter({ hasText: "Shared wave" });
  await expect(managed).toHaveCount(2);
  const labels = await managed.allTextContents();
  expect(new Set(labels).size).toBe(2);
  expect(
    labels.every((t) => t.includes("Twin account") && t.includes("W-7")),
  ).toBe(true);
  await link(page, "招聘報表").click();
  const clients = page.getByLabel("客戶", { exact: true }),
    batches = page.getByLabel("招聘批次");
  const same = clients.locator("option").filter({ hasText: "Twin account" });
  await expect(same).toHaveCount(2);
  expect(new Set(await same.allTextContents()).size).toBe(2);
  for (const [c, b, o] of [
    [client, batch, role],
    [clientTwo, batchTwo, roleTwo],
  ]) {
    const cLabel = await clients
      .locator('option[value="' + c + '"]')
      .textContent();
    await clients.selectOption({ label: cLabel });
    const bLabel = await batches
      .locator('option[value="' + b + '"]')
      .textContent();
    expect(bLabel).toContain(cLabel);
    await batches.selectOption({ label: bLabel });
    await button(page, "檢視報表").click();
    await expect(link(page, "Team adviser")).toHaveAttribute(
      "href",
      new RegExp("id=" + o + "$"),
    );
  }
});

test("a released placement is selectable as replacement while unused retired seats stay out of the picker", async ({
  page,
}) => {
  await login(page, "lead", "NorthPier-demo");
  await page.goto("/?view=opening&id=" + lab);
  await expect(button(page, "確認已接受並預留席位")).toBeVisible();
  await expect(page.getByLabel("替補空缺（選填）")).toHaveCount(0);
  await button(page, "確認已接受並預留席位").click();
  await expect(
    page.getByText("聘書 v1 · 已接受", { exact: true }),
  ).toBeVisible();
  const db = browserWorkspace(),
    s = () => project(history(db, lab)),
    write = (op, payload) =>
      command(db, "lead", {
        id: uid("cmd"),
        op,
        target: lab,
        payload,
        version: db.prepare("SELECT version FROM openings WHERE id=?").get(lab)
          .version,
      });
  const p = Object.values(s().placements)[0];
  write("confirm", { placement: p.id });
  write("depart", { placement: p.id, reason: "Departure" });
  write("application", { name: "Actual replacement" });
  write("issue", {
    cycle: Object.keys(s().cycles).at(-1),
    expires: "2099-01-01",
    planned: "2030-11-01",
  });
  db.close();
  await page.reload();
  const pick = page.getByLabel("替補空缺（選填）");
  await expect(pick.locator("option")).toHaveCount(2);
  await pick.selectOption(p.seat);
  await button(page, "確認已接受並預留席位").click();
  await expect(page.getByText("聘書 v1 · 已接受", { exact: true })).toHaveCount(
    2,
  );
  const historyAfter = await api(page, "opening", { id: lab });
  expect(Object.values(historyAfter.state.placements).at(-1).previous).toBe(
    p.id,
  );
});

test("a consultant can withdraw a used seat, change the mandate and record an independent new hire", async ({
  page,
}) => {
  await login(page, "lead", "NorthPier-demo");
  await page.goto("/?view=opening&id=" + cancelledRole);
  const current = () => api(page, "opening", { id: cancelledRole });
  const initial = await current(),
    former = Object.values(initial.state.placements)[0];
  await button(page, "席位與批次").click();
  await page.getByText("處理席位", { exact: true }).click();
  const seatForm = page
    .locator("form")
    .filter({ has: page.getByLabel("席位操作") });
  await seatForm.getByLabel("席位操作").selectOption("retire");
  await seatForm
    .getByLabel("原因", { exact: true })
    .fill("Client cancelled this vacancy");
  await seatForm.getByRole("button", { name: "調整席位" }).click();
  await expect(page.getByText("處理席位", { exact: true })).toHaveCount(0);
  await page.getByText("調整招聘目標", { exact: true }).click();
  const targetForm = page
    .locator("form")
    .filter({ has: page.getByLabel("新目標類別") });
  await targetForm.getByLabel("新目標類別").selectOption("rolling");
  await targetForm.getByLabel("原因", { exact: true }).fill("Rolling mandate");
  await targetForm.getByRole("button", { name: "調整目標" }).click();
  await expect(page.locator(".brief")).toContainText("持續招聘");
  await button(page, "申請與聘書").click();
  await expect(button(page, "確認已接受並預留席位")).toBeVisible();
  await expect(page.getByLabel("替補空缺（選填）")).toHaveCount(0);
  const view = await current(),
    offer = Object.values(view.state.offers).find((x) => x.state === "issued");
  const response = await page.request.post("/api/workspace", {
    data: {
      action: "command",
      id: uid("cmd"),
      op: "accept",
      target: cancelledRole,
      version: view.version,
      payload: { offer: offer.id, vacancy: former.seat },
    },
  });
  expect(response.status()).toBe(409);
  await button(page, "確認已接受並預留席位").click();
  await expect(page.getByText("聘書 v1 · 已接受", { exact: true })).toHaveCount(
    2,
  );
  const final = await current(),
    hire = Object.values(final.state.placements).find(
      (p) => p.id !== former.id,
    );
  expect(final.state.placements[former.id]).toEqual(former);
  expect(hire.previous).toBeNull();
  expect(hire.seat).not.toBe(former.seat);
});

test("same-day follow-ups open the selected candidate and party, reschedule or complete and return to My work", async ({
  page,
}) => {
  await login(page, handler);
  await link(page, "待辦跟進").click();
  await page.getByLabel("只顯示我負責的跟進").check();
  const queue = await api(page, "work"),
    candidateRows = queue.filter((t) => t.party === "candidate");
  expect(candidateRows).toHaveLength(2);
  expect(candidateRows[0].due).toBe(candidateRows[1].due);
  expect(JSON.stringify(queue)).not.toContain("Twin account");
  expect(JSON.stringify(queue)).not.toContain("Shared wave");
  expect(JSON.stringify(queue)).not.toContain("Fictional client contact");
  const may = link(page, "May Example · 候選人跟進"),
    jun = link(page, "Jun Example · 候選人跟進");
  const mayURL = await may.getAttribute("href"),
    junURL = await jun.getAttribute("href");
  expect(mayURL).not.toBe(junURL);
  await may.click();
  await expect(
    page.getByRole("heading", { name: "May Example · 候選人跟進" }),
  ).toBeVisible();
  await page.getByLabel("新跟進日期").fill("2030-11-15");
  await button(page, "儲存新日期並返回").click();
  await expect(page.getByLabel("只顯示我負責的跟進")).toBeChecked();
  await expect(may.locator("xpath=ancestor::li")).toContainText("2030-11-15");
  await expect(jun.locator("xpath=ancestor::li")).toContainText("2030-10-03");
  await jun.click();
  await button(page, "完成跟進並返回").click();
  await expect(jun).toHaveCount(0);
  await expect(may).toBeVisible();
  await expect(link(page, "Jun Example · 客戶跟進")).toBeVisible();
  expect(
    (
      await page.request.get(
        "/api/workspace?view=followup&id=" +
          roleTwo +
          "&task=" +
          candidateRows[0].id,
      )
    ).status(),
  ).toBe(403);
  await button(page, "登出").click();
  await expect(
    page.getByRole("heading", { name: "登入招聘工作區" }),
  ).toBeVisible();
  await login(page, "lead", "NorthPier-demo");
  await link(page, "待辦跟進").click();
  await expect(
    link(page, "Jun Example · 客戶跟進").locator("xpath=ancestor::li"),
  ).toContainText("Fictional client contact");
  await expect(
    link(page, "Jun Example · 客戶跟進").locator("xpath=ancestor::li"),
  ).toContainText("Shared wave");
});
