import { browserWorkspace } from "./browser-workspace.mjs";
import { test, expect } from "@playwright/test";
import { performance } from "node:perf_hooks";
import { addUser, now } from "../lib/store.mjs";
import { grant } from "../lib/scope.mjs";
import { directory, portfolio } from "../lib/read.mjs";
test("200 clients and 2,000 roles keep search in the first viewport and pages stable", async ({
  page,
}) => {
  const db = browserWorkspace(),
    t = now();
  db.transaction(() => {
    addUser(db, "growth", "示範組合主管", "growth-fixture");
    const client = db.prepare("INSERT INTO clients(id,name,ref) VALUES(?,?,?)");
    const role = db.prepare(
      "INSERT INTO openings(id,client,title,ref,restricted,brief,nextAction,version) VALUES(?,?,?,?,1,'','',1)",
    );
    const created = db.prepare(
      "INSERT INTO events(id,opening,version,kind,effective,recorded,actor,command,reason,payload) VALUES(?,?,1,'created',?,?,'growth',?,'created',?)",
    );
    for (let i = 0; i < 200; i++) {
      const c = "growth-cl-" + i;
      client.run(
        c,
        "Fictional Studio " + String(i).padStart(3, "0"),
        "GR-" + i,
      );
      grant(db, "growth", "client", c, "label");
      for (let j = 0; j < 10; j++) {
        const o = "growth-op-" + i + "-" + j;
        role.run(o, c, "Showroom adviser", "DESK-" + i + "-" + j);
        created.run(
          "event-" + o,
          o,
          t,
          t,
          "cmd-" + o,
          JSON.stringify({ mode: "rolling", owner: "growth" }),
        );
        grant(db, "growth", "opening", o, "manage");
      }
    }
  }).immediate();
  const start = performance.now(),
    first = directory(db, "growth"),
    mid = performance.now(),
    found = portfolio(db, "growth", { q: "DESK-199-9" }),
    end = performance.now();
  console.log("Fictional portfolio benchmark (ms)", {
    directory: Math.round(mid - start),
    referenceSearch: Math.round(end - mid),
  });
  expect(first.clients.length).toBe(10);
  expect(first.total).toBe(200);
  expect(found.total).toBe(1);
  const second = portfolio(db, "growth", { page: 2 }).rows.map((x) => x.id);
  expect(second).toEqual(
    portfolio(db, "growth", { page: 2 }).rows.map((x) => x.id),
  );
  db.close();
  await page.goto("/");
  await page.getByLabel("帳戶", { exact: true }).fill("growth");
  await page.getByLabel("密碼").fill("growth-fixture");
  await page.getByRole("button", { name: "登入", exact: true }).click();
  const search = page.getByLabel("搜尋客戶或職位");
  await expect(search).toBeInViewport();
  await expect(page.locator(".clientlist>a")).toHaveCount(10);
  await page.getByRole("link", { name: "下一頁客戶" }).click();
  await expect(page.locator(".clientlist")).toContainText(
    "Fictional Studio 010",
  );
  await search.fill("DESK-199-9");
  await search.press("Enter");
  await expect(page.locator(".clientlist>a")).toHaveCount(1);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page
    .getByRole("link", { name: "Showroom adviser", exact: true })
    .click();
  await expect(page.locator(".sub")).toContainText("DESK-199-9");
});
