import { test, expect } from "@playwright/test";

// A one-second PCM tone for the default, provider-free checks.
function sound() {
  const bytes = Buffer.alloc(32044);
  // A distinct phase prevents another run from reopening an existing upload.
  const phase = Math.random() * 2 * Math.PI;
  bytes.write("RIFF");
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(16000, 24);
  bytes.writeUInt32LE(32000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(32000, 40);
  for (let i = 0; i < 16000; i++)
    bytes.writeInt16LE(
      Math.round(800 * Math.sin((i * Math.PI) / 16 + phase)),
      44 + i * 2,
    );
  return bytes;
}

test("an authorized manager uploads a recording, reviews a timed note and reopens its source", async ({
  page,
  baseURL,
}) => {
  await page
    .context()
    .addCookies([{ name: "talent_language", value: "zh-HK", url: baseURL }]);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const api = page.request;
  expect((await api.get("/api/interviews")).status()).toBe(401);
  await page.goto("/");
  await page.getByLabel("帳戶", { exact: true }).fill("lead");
  await page.getByLabel("密碼").fill("NorthPier-demo");
  await button("登入").click();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "面試紀錄", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "面試紀錄", exact: true }),
  ).toBeVisible();
  const { openings } = await (await api.get("/api/interviews")).json();
  const opening = openings.find((o) => o.title === "Store manager");
  const person = opening.people.find((p) => p.name === "Morgan Lau");
  const path = new URL(page.url()).pathname;
  const consent = page.getByRole("checkbox", { name: /已取得所有參與者/ });
  const role = page.getByRole("combobox", { name: "職位", exact: true });
  const applicant = page.getByRole("combobox", { name: "候選人", exact: true });
  await page.goto(path + "?view=interviews&new=1");
  await role.selectOption(opening.id);
  await applicant.selectOption(person.id);
  await consent.check();
  await applicant.selectOption(
    opening.people.find((p) => p.id !== person.id).id,
  );
  await expect(consent).not.toBeChecked();
  await consent.check();
  await role.selectOption(
    openings.find((o) => o.id !== opening.id && o.people.length).id,
  );
  await expect(consent).not.toBeChecked();
  await page.goto(
    path +
      "?view=interviews&new=1&opening=" +
      opening.id +
      "&person=" +
      person.id,
  );
  await expect(button("開始錄音")).toBeDisabled();
  await consent.check();
  await page.locator("input[type=file]").setInputFiles({
    name: "fictional-tone.wav",
    mimeType: "audio/wav",
    buffer: sound(),
  });
  await expect(consent).not.toBeChecked();
  await expect(button("只儲存錄音")).toBeDisabled();
  await page.getByLabel("原錄音時間（香港時間）").fill("2026-04-10T14:35");
  await page.getByLabel("面談主題").fill("面談主題");
  if (await page.getByLabel("預計發言人數").count()) {
    await page.getByLabel("預計發言人數").fill("2");
  }
  await consent.check();
  const uploaded = page.waitForResponse(
    (r) =>
      r.url().includes("/api/interviews") && r.request().method() === "POST",
  );
  await button("只儲存錄音").click();
  expect((await uploaded).status()).toBe(201);
  await expect(page.getByText(/錄音於/)).toBeVisible();
  await button("人手記錄").click();
  await page.getByLabel("第 1 段發言者", { exact: true }).fill("招聘顧問");
  await expect(page.getByLabel("第 1 段發言者身分")).toHaveValue("interviewer");
  await page.getByLabel("第 1 段內容").fill("測試音訊");
  await button("確認已覆核").click();
  await expect(page.getByText("已完成人手覆核。")).toBeVisible();
  await page.reload();
  await expect(page.getByText("測試音訊")).toBeVisible();
  await page.locator(".iv-time").click();
  await expect
    .poll(() =>
      page.locator(".iv-player audio").evaluate((player) => player.currentTime),
    )
    .toBeGreaterThan(0);
  const id = new URL(page.url()).searchParams.get("id");
  const meta = await (await api.get("/api/interviews?id=" + id)).json();
  expect(meta.recordedAt).toBe("2026-04-10T06:35:00.000Z");
  expect(meta.segments[0].speakerRole).toBe("interviewer");
  const response = await api.get("/api/interviews?audio=" + id, {
    headers: { range: "bytes=0-3" },
  });
  expect(response.status()).toBe(206);
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect((await response.body()).toString()).toBe("RIFF");
  expect(
    (
      await api.post("/api/interviews", {
        headers: { origin: "https://untrusted.invalid" },
        data: { id, action: "save" },
      })
    ).status(),
  ).toBe(403);
  await button("編輯及覆核").click();
  await page.locator(".iv-player audio").evaluate((a) => {
    a.pause();
    a.currentTime = 0.45;
  });
  await page
    .getByLabel("第 1 段內容")
    .evaluate((box) => box.setSelectionRange(2, 2));
  await button("拆成兩段").click();
  await expect(page.getByLabel("第 1 段內容")).toHaveValue("測試");
  await expect(page.getByLabel("第 2 段內容")).toHaveValue("音訊");
  await expect(page.getByLabel("第 2 段發言者", { exact: true })).toHaveValue(
    "",
  );
  await button("取消編輯").click();
  await button("為發言者命名").click();
  await page.getByLabel("招聘顧問 的新名稱").fill("Robin");
  await expect(page.locator(".iv-voice-form select")).toHaveValue("");
  await button("套用至 1 段").click();
  await expect(page.getByLabel("第 1 段發言者", { exact: true })).toHaveValue(
    "Robin",
  );
  await page.getByLabel("第 1 段內容").fill("新草稿");
  await button("儲存草稿").click();
  await expect(page.getByText("已儲存草稿。")).toBeVisible();
  await page.goto(path + "?view=interviews&id=" + id + "&revision=1&t=0.5");
  await expect(page.getByText("歷史版本")).toBeVisible();
  await expect(page.getByText("測試音訊")).toBeVisible();
  await expect(button("編輯及覆核")).toHaveCount(0);
  await expect
    .poll(() => page.locator(".iv-player audio").evaluate((a) => a.currentTime))
    .toBeCloseTo(0.5);
  await page
    .getByRole("combobox", { name: "Language / 語言" })
    .selectOption("en");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(
    page.getByRole("heading", { name: "Transcript", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Previous version", { exact: true }),
  ).toBeVisible();
  await expect(
    page.locator(".iv-lines").getByText("Recruiter", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("面談主題", { exact: true })).toBeVisible();
  await expect(page.getByText("測試音訊", { exact: true })).toBeVisible();
  await expect(button("Play segment 1 from 00:00")).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);

  // Keep a historical revision playing in another tab while the manager
  // withdraws the recording on its current revision.
  const other = await page.context().newPage();
  await other.goto(page.url());
  await other.locator(".iv-time").click();
  await other.locator(".iv-player audio").evaluate((a) => {
    a.loop = true;
  });
  await page.goto(path + "?view=interviews&id=" + id);
  await page.getByText("Withdraw recording", { exact: true }).click();
  await expect(button("Confirm withdrawal")).toBeDisabled();
  await page
    .getByLabel("Reason for withdrawal")
    .fill("Wrong applicant selected");
  await expect(button("Confirm withdrawal")).toBeDisabled();
  await page
    .getByRole("checkbox", { name: /Withdraw the entire recording/ })
    .check();
  await button("Confirm withdrawal").click();
  await expect(
    page.getByRole("heading", { name: "Withdrawn recordings" }),
  ).toBeVisible();
  await expect(other.getByText(/This interview was withdrawn/)).toBeVisible();
  await expect(other.locator("audio")).toHaveCount(0);
  await other.close();
  for (const query of [
    "audio=" + id,
    "id=" + id + "&revision=1",
    "available=" + id,
  ])
    expect((await api.get("/api/interviews?" + query)).status()).toBe(404);
  expect(
    (
      await api.post("/api/interviews", {
        data: { action: "transcribe", id, version: 2 },
      })
    ).status(),
  ).toBe(404);
  await page
    .locator(".iv-recover summary")
    .filter({ hasText: person.name })
    .first()
    .click();
  await expect(
    page.locator(".iv-recover[open]").getByText("Wrong applicant selected"),
  ).toBeVisible();
  const recovery = page.locator(".iv-recover[open]");
  await recovery
    .getByRole("combobox", { name: "Opening", exact: true })
    .selectOption(opening.id);
  const destination = recovery.getByRole("combobox", {
    name: "Candidate",
    exact: true,
  });
  await destination.selectOption(person.id);
  const freshConsent = recovery.getByRole("checkbox");
  await freshConsent.check();
  const corrected = opening.people.find((p) => p.id !== person.id);
  await destination.selectOption(corrected.id);
  await expect(freshConsent).not.toBeChecked();
  const restore = button("Correct application and restore recording");
  await expect(restore).toBeDisabled();
  await freshConsent.check();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await restore.click();
  await expect(
    page.getByRole("heading", { name: corrected.name, exact: true }),
  ).toBeVisible();
  await expect(page.getByText("新草稿")).toHaveCount(0);
  await expect(page.getByText("面談主題")).toHaveCount(0);
  const nextId = new URL(page.url()).searchParams.get("id");
  expect(nextId).not.toBe(id);
  expect((await api.get("/api/interviews?audio=" + id)).status()).toBe(404);
  expect((await api.get("/api/interviews?audio=" + nextId)).status()).toBe(200);
  // Two simultaneous retries of a return correction must resolve to the same
  // new recording, without reactivating either of the two former links.
  const back = await api.post("/api/interviews", {
    data: {
      action: "withdraw",
      id: nextId,
      version: 0,
      reason: "Return to original application",
      confirm: true,
    },
  });
  expect(back.status()).toBe(200);
  const { receipt } = await back.json();
  const retry = () =>
    api.post("/api/interviews", {
      data: {
        action: "restore",
        id: receipt,
        opening: opening.id,
        person: person.id,
        consent: true,
      },
    });
  const returned = await Promise.all([retry(), retry()]);
  expect(returned.map((response) => response.status())).toEqual([200, 200]);
  const results = await Promise.all(
    returned.map((response) => response.json()),
  );
  expect(results[0].id).toBe(results[1].id);
  expect(results.filter((r) => r.duplicate)).toHaveLength(1);
  const latest = results[0].id;
  expect(new Set([id, nextId, latest]).size).toBe(3);
  expect(results[0].versions).toEqual([]);
  for (const old of [id, nextId]) {
    expect((await api.get("/api/interviews?audio=" + old)).status()).toBe(404);
    expect((await api.get("/api/interviews?id=" + old)).status()).toBe(404);
  }
  await page.goto(path + "?view=interviews&id=" + latest);
  await expect(
    page.getByRole("heading", { name: person.name, exact: true }),
  ).toBeVisible();
  await expect(page.getByText("測試音訊")).toHaveCount(0);
});
