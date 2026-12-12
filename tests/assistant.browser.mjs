import { test, expect } from "@playwright/test";

test("a consultant previews two authorized applicants, switches model and keeps the review local", async ({
  page,
  baseURL,
}) => {
  await page
    .context()
    .addCookies([{ url: baseURL, name: "talent_language", value: "zh-HK" }]);
  const posted = [];
  page.on("request", (req) => {
    if (req.method() === "POST" && req.url().includes("/api/assistant"))
      posted.push(req.postDataJSON().action);
  });
  const api = page.request;
  expect((await api.get("/api/assistant")).status()).toBe(401);
  await page.goto("/?view=assistant");
  await page.getByLabel("帳戶", { exact: true }).fill("sales");
  await page.getByLabel("密碼", { exact: true }).fill("NorthPier-demo");
  await page.getByRole("button", { name: "登入", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "招聘助理", exact: true }),
  ).toBeVisible();
  const menu = await api.get("/api/assistant");
  expect(menu.headers()["cache-control"]).toContain("no-store");
  const { openings, providers } = await menu.json();
  expect(openings.map((o) => o.title)).toEqual(["Sales associate"]);
  expect(providers.map((p) => p.id)).toEqual(["openai", "opencode-go", "qwen"]);
  expect((await api.get("/api/assistant?opening=unavailable")).status()).toBe(
    403,
  );
  expect(
    (
      await api.get("/api/assistant", {
        headers: { "x-talent-organization": "unavailable" },
      })
    ).status(),
  ).toBe(404);
  expect(
    (
      await api.post("/api/assistant", {
        data: { action: "preview" },
        headers: { origin: "https://untrusted.invalid" },
      })
    ).status(),
  ).toBe(403);
  const select = (name) => page.getByRole("combobox", { name, exact: true });
  await select("職位").selectOption(openings[0].id);
  await select("候選人 A").selectOption({ index: 1 });
  await select("候選人 B").selectOption({ index: 1 });
  await page.getByRole("button", { name: "預覽本機資料" }).click();
  await expect(
    page.getByRole("heading", { name: "本機資料預覽" }),
  ).toBeVisible();
  await expect(page.locator("#assist-J1")).toContainText("Sales associate");
  await expect(page.locator("#assist-A1")).toContainText("申請紀錄");
  await expect(page.locator("#assist-B1")).toContainText("申請紀錄");
  for (const provider of providers) {
    await select("供應商").selectOption(provider.id);
    await select("模型").selectOption(provider.models.at(-1));
    await expect(select("模型")).toHaveValue(provider.models.at(-1));
    if (provider.configured)
      await expect(
        page.getByRole("button", { name: "交給 AI 整理" }),
      ).toBeDisabled();
    else if (provider.id === "qwen")
      await expect(page.getByText(/自託管 Qwen 服務/)).toBeVisible();
    else await expect(page.getByText(/尚未設定金鑰/)).toBeVisible();
  }
  await page.setViewportSize({ width: 375, height: 812 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page
    .getByRole("textbox", { name: /想核實/ })
    .fill("還有哪些具體事例？");
  await expect(page.locator("#assist-J1")).toHaveCount(0);
  expect(posted).toEqual(["preview"]);
});

test("the English conversation follows a cited excerpt across providers with fresh approval", async ({
  page,
  baseURL,
}) => {
  // The real local API supplies every preview. Only the browser's simulated
  // provider availability and completions are intercepted, with no live keys.
  const requests = [];
  const previews = [];
  const answers = [];
  const approvals = [];
  await page
    .context()
    .addCookies([{ url: baseURL, name: "talent_language", value: "en" }]);
  const api = page.request;
  expect(
    (
      await api.post("/api/workspace", {
        data: { action: "login", user: "lead", password: "NorthPier-demo" },
      })
    ).ok(),
  ).toBe(true);
  const menu = await (await api.get("/api/assistant")).json();
  const opening = menu.openings.find((o) => o.title === "Store manager").id;
  const list = await (
    await api.get("/api/assistant?opening=" + opening)
  ).json();
  const [a, b] = list.people.filter((p) => p.applied && p.profile);
  expect(a && b).toBeTruthy();

  await page.route("**/api/assistant**", async (route) => {
    const req = route.request();
    if (req.method() === "GET") {
      if (!new URL(req.url()).search) {
        return route.fulfill({
          json: {
            ...menu,
            providers: [
              ...menu.providers.map((p) => ({ ...p, configured: true })),
              {
                id: "bedrock",
                label: "Amazon Bedrock",
                configured: true,
                region: "ap-east-1",
                models: ["fixture.test-model-v1:0"],
              },
            ],
          },
        });
      }
      return route.continue();
    }
    const body = req.postDataJSON();
    requests.push(body);
    if (body.action === "preview") {
      const response = await route.fetch();
      const preview = await response.json();
      previews.push(preview);
      return route.fulfill({ response, json: preview });
    }
    if (body.action === "authorize") {
      if (body.provider === "bedrock")
        return route.fulfill({
          status: 409,
          json: { error: "Fixture region changed." },
        });
      const response = await route.fetch();
      const data = await response.json();
      approvals.push(data.approval);
      return route.fulfill({ response, json: data });
    }
    if (body.action !== "ask") return route.abort();
    const preview = previews.at(-1);
    const result = {
      provider: body.provider,
      model: body.model,
      rows: preview.subjects.map((subject) => {
        const source = preview.sources.find((s) => s.id.startsWith(subject.id));
        return {
          subject: subject.id,
          source: source.id,
          quote: source.text.split("\n").at(-1).slice(0, 20),
          answer:
            "Fictional finding for " +
            subject.id +
            " on turn " +
            (answers.length + 1),
          question: "Which tasks did you lead personally?",
        };
      }),
    };
    answers.push(result);
    return route.fulfill({ json: result });
  });
  const select = (name) => page.getByRole("combobox", { name, exact: true });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const consent = page.getByRole("checkbox", {
    name: /reviewed this material/,
  });
  const input = page.getByRole("textbox", {
    name: /What would you like to check/,
  });
  const send = button("Ask the assistant");
  const preview = button("Preview evidence");
  await page.goto("/?view=assistant&opening=" + opening + "&person=" + a.id);
  await expect(
    page.getByRole("heading", { name: "Recruiter assistant", exact: true }),
  ).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(select("Provider")).toHaveValue("");
  await expect(select("Candidate A")).toHaveValue(a.id);
  await select("Candidate B").selectOption(b.id);
  await select("Provider").selectOption("openai");
  await input.fill("Check both records for team leadership.");
  await preview.click();
  await expect(send).toBeDisabled();
  await consent.check();
  await send.click();
  await expect(
    page.getByText("Fictional finding for A on turn 1"),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Open source A1", exact: true }),
  ).toHaveAttribute("href", "?view=talents&person=" + a.id);

  await button("Follow up on A1").click();
  await expect(
    page.getByText("Follow-up on A1", { exact: true }),
  ).toBeVisible();
  const excerpt = page.getByRole("textbox", { name: /Excerpt A1/ });
  const quote = answers[0].rows[0].quote;
  await expect(excerpt).toHaveValue(quote);
  await expect(input).toHaveValue(answers[0].rows[0].question);
  expect(previews.at(-1).sources.map((s) => s.id)).toEqual(["J1", "A1"]);
  expect(previews.at(-1).sources[1].text).toEqual(quote);
  expect(answers).toHaveLength(1);
  await expect(consent).not.toBeChecked();
  await consent.check();
  await select("Provider").selectOption("qwen");
  await expect(consent).not.toBeChecked();
  await expect(select("Model")).toHaveValue("Qwen/Qwen4-35B-A3B");
  await expect(page.getByText(/Send to Qwen \(self-hosted\)/)).toBeVisible();
  await consent.check();
  await select("Provider").selectOption("bedrock");
  await expect(consent).not.toBeChecked();
  await expect(select("Model")).toHaveValue("fixture.test-model-v1:0");
  await expect(
    page.getByText(/goes to Amazon Bedrock in ap-east-1/),
  ).toBeVisible();
  await expect(
    page.getByText(/Send to Amazon Bedrock · ap-east-1/),
  ).toBeVisible();
  await expect(send).toBeDisabled();
  await consent.check();
  await select("Provider").selectOption("opencode-go");
  await expect(consent).not.toBeChecked();
  await consent.check();
  await select("Model").selectOption("kimi-k3");
  await expect(send).toBeDisabled();
  await excerpt.fill(quote.slice(0, 8));
  await input.fill("Which responsibilities need checking?");
  await expect(send).toHaveCount(0);
  await preview.click();
  await expect(consent).not.toBeChecked();
  await consent.check();
  await send.click();
  await expect(
    page.getByText("Fictional finding for A on turn 2"),
  ).toBeVisible();
  await expect(page.locator(".assist-turn")).toHaveCount(2);
  await expect(page.locator(".assist-turn").last()).toContainText(
    "OpenCode Go · kimi-k3",
  );
  await page.locator(".assist-turn").first().locator("summary").click();
  await expect(
    page.getByText("Fictional finding for B on turn 1"),
  ).toBeVisible();
  expect(requests.map((r) => r.action)).toEqual([
    "preview",
    "authorize",
    "ask",
    "preview",
    "preview",
    "authorize",
    "ask",
  ]);
  expect(approvals).toHaveLength(2);
  expect(approvals[0]).toMatch(/^[0-9a-f]{64}$/);
  expect(approvals[1]).not.toEqual(approvals[0]);
  expect(requests.at(-1)).toMatchObject({
    approval: approvals[1],
    language: "en",
    model: "kimi-k3",
    provider: "opencode-go",
    confirm: true,
    focus: { id: "A1", quote: quote.slice(0, 8) },
    token: previews.at(-1).token,
  });
  expect(JSON.stringify(requests.at(-1))).not.toMatch(
    /Check both records|Fictional finding|Which tasks did you lead|history|messages/,
  );
  expect(requests.at(-1)).not.toHaveProperty("region");
  await page.setViewportSize({ width: 375, height: 812 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await select("Candidate B").selectOption("");
  await expect(page.locator(".assist-turn")).toHaveCount(0);
  await expect(excerpt).toHaveCount(0);
  await expect(input).toHaveValue("");
  await expect(send).toHaveCount(0);
  await select("Provider").selectOption("bedrock");
  await preview.click();
  await consent.check();
  await send.click();
  await expect(page.getByText("Fixture region changed.")).toBeVisible();
  expect(requests.at(-1)).toMatchObject({
    action: "authorize",
    provider: "bedrock",
    region: "ap-east-1",
    model: "fixture.test-model-v1:0",
  });
  expect(JSON.stringify(requests.at(-1))).not.toMatch(
    /arn:|amazonaws|apiKey|credentials/,
  );
  expect(answers).toHaveLength(2);
});

test("a confirmed Qwen turn goes through the assistant API and Pi to the isolated vLLM fixture", async ({
  page,
  baseURL,
}) => {
  // This path only runs with scripts/browser-check.mjs's generated database
  // and its own loopback server. Never ask an operator-configured endpoint.
  test.skip(
    !process.env.TALENT_TEST_WORKSPACE?.startsWith("check-") ||
      !/^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(process.env.QWEN_BASE_URL || ""),
  );
  await page
    .context()
    .addCookies([{ url: baseURL, name: "talent_language", value: "en" }]);
  const api = page.request;
  expect(
    (
      await api.post("/api/workspace", {
        data: { action: "login", user: "lead", password: "NorthPier-demo" },
      })
    ).ok(),
  ).toBe(true);
  const menu = await (await api.get("/api/assistant")).json();
  expect(JSON.stringify(menu)).not.toContain(process.env.QWEN_BASE_URL);
  const qwen = menu.providers.find((p) => p.id === "qwen");
  expect(qwen.configured).toBe(true);
  const opening = menu.openings.find((o) => o.title === "Store manager").id;
  await page.goto("/?view=assistant&opening=" + opening);
  await page
    .getByRole("combobox", { name: "Provider", exact: true })
    .selectOption("qwen");
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("Preview evidence").click();
  const ask = button("Ask the assistant");
  await expect(ask).toBeDisabled();
  await page.getByRole("checkbox", { name: /reviewed this material/ }).check();
  const response = page.waitForResponse(
    (r) =>
      r.url().includes("/api/assistant") &&
      r.request().method() === "POST" &&
      r.request().postDataJSON().action === "ask",
  );
  await ask.click();
  expect((await response).status()).toBe(200);
  const turn = page.locator(".assist-turn");
  await expect(turn).toContainText("Qwen (self-hosted) · Qwen/Qwen4-35B-A3B");
  await expect(turn).toContainText(
    "Fictional evidence leaves the scope unclear.",
  );
  await expect(
    turn.getByRole("link", { name: "Open source J1" }),
  ).toHaveAttribute("href", "?view=opening&id=" + opening);
});

test("an applicant's question opens its role source only when that brief was included", async ({
  page,
  baseURL,
}) => {
  await page
    .context()
    .addCookies([{ url: baseURL, name: "talent_language", value: "zh-HK" }]);
  expect(
    (
      await page.request.post("/api/workspace", {
        data: { action: "login", user: "lead", password: "NorthPier-demo" },
      })
    ).ok(),
  ).toBe(true);
  const { openings } = await (await page.request.get("/api/assistant")).json();
  const opening = openings.find((item) => item.ref === "NPR-102").id;
  const { people } = await (
    await page.request.get("/api/assistant?opening=" + opening)
  ).json();
  const person = people.find((item) => item.applied && !item.profile).id;
  await page.goto("/?view=assistant&opening=" + opening + "&person=" + person);
  await page
    .getByRole("combobox", { name: "供應商", exact: true })
    .selectOption("qwen");
  const ask = async () => {
    await page
      .getByRole("button", { name: "預覽本機資料", exact: true })
      .click();
    await page.getByRole("checkbox", { name: /我已核對內容/ }).check();
    await page
      .getByRole("button", { name: "交給 AI 整理", exact: true })
      .click();
    await expect(page.locator(".assist-turn").last()).toBeVisible();
  };
  await ask();
  const roleCitation = page.getByRole("link", { name: /追問所用的職位簡介/ });
  await expect(roleCitation).toBeVisible();
  const href = await roleCitation.getAttribute("href");
  expect(new URL(href, baseURL).searchParams.get("id")).toBe(opening);
  const [source] = await Promise.all([
    page.waitForEvent("popup"),
    roleCitation.click(),
  ]);
  await expect(
    source.getByRole("heading", { name: "Sales associate", exact: true }),
  ).toBeVisible();
  await source.close();
  await page
    .getByRole("combobox", { name: "資料來源範圍", exact: true })
    .selectOption("application");
  await ask();
  await expect(page.locator(".assist-turn").last()).toContainText(
    "您有處理過類似工作的例子嗎",
  );
  await expect(roleCitation).toHaveCount(0);
  await expect(page.locator("#assist-J1")).toHaveCount(0);
});
