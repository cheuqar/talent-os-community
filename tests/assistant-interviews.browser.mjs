import { test, expect } from "@playwright/test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { login } from "../lib/store.mjs";
import { browserWorkspace } from "./browser-workspace.mjs";

// Only the disposable browser-check workspace uses this fixture. Never ask
// a configured external provider or modify an operator's recordings.
test.beforeEach(async ({ page }) => {
  test.skip(
    !process.env.TALENT_TEST_WORKSPACE?.startsWith("check-") ||
      !/^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(process.env.QWEN_BASE_URL || ""),
  );
  expect(
    (
      await page.request.post("/api/workspace", {
        data: { action: "login", user: "lead", password: "NorthPier-demo" },
      })
    ).ok(),
  ).toBe(true);
});

function silentAudio() {
  const bytes = Buffer.alloc(64044);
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
  bytes.writeUInt32LE(64000, 40);
  return bytes;
}

async function sample(api) {
  const { openings } = await (await api.get("/api/interviews")).json();
  const opening = openings.find((o) => o.title === "Store manager");
  const person = opening.people.find((p) => p.name === "Casey Yan");
  return { opening: opening.id, person: person.id };
}

async function reviewedClip(api, fixture = 0) {
  const candidate = await sample(api);
  const audio = silentAudio();
  audio[60] = fixture;
  const upload = await api.post("/api/interviews", {
    multipart: {
      ...candidate,
      title: "Fictional store interview",
      audio: {
        name: "sample.wav",
        mimeType: "audio/wav",
        buffer: audio,
      },
      consent: "true",
    },
  });
  expect(upload.status()).toBe(201);
  const { id, version } = await upload.json();
  const save = await api.post("/api/interviews", {
    data: {
      action: "review",
      id,
      version,
      segments: [
        {
          start: 0,
          end: 0.4,
          speaker: "Interviewer",
          speakerRole: "interviewer",
          text: "Private interviewer line.",
        },
        {
          start: 0.45,
          end: 0.9,
          speaker: "Participant",
          speakerRole: "candidate",
          text: "I checked the closing report.",
        },
        {
          start: 1,
          end: 1.3,
          speaker: "Guest",
          speakerRole: "unidentified",
          text: "Private unidentified line.",
        },
        {
          start: 1.35,
          end: 1.9,
          speaker: "Participant",
          speakerRole: "candidate",
          text: "My supervisor signed off.",
        },
      ],
    },
  });
  expect(save.status()).toBe(200);
  return save.json();
}

test("a reviewed interview opens a scoped debrief, requires separate consent, and blocks stale copying after withdrawal", async ({
  page,
  baseURL,
}) => {
  await page
    .context()
    .addCookies([{ url: baseURL, name: "talent_language", value: "en" }]);
  // Capture only in the isolated page. Never write the system clipboard.
  await page.addInitScript(() => {
    window.notes = [];
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (text) => window.notes.push(text) },
    });
  });
  const api = page.request;
  const clip = await reviewedClip(api);
  const posted = [];
  page.on("request", (req) => {
    if (req.method() === "POST" && req.url().includes("/api/assistant"))
      posted.push(req.postDataJSON());
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const select = (name) => page.getByRole("combobox", { name, exact: true });
  await page.goto("/?view=interviews&id=" + clip.id);
  await page
    .getByRole("link", { name: "Interview debrief and follow-up" })
    .click();
  await expect(select("Assistant task")).toHaveValue("interview-debrief");
  await expect(select("Candidate A")).toHaveValue(clip.person);
  await expect(select("Candidate B")).toHaveCount(0);
  await expect(select("Reviewed transcript for A")).toHaveValue(
    JSON.stringify({ id: clip.id, part: 0, version: clip.version }),
  );
  await select("Provider").selectOption("qwen");
  expect(posted).toEqual([]);
  await button("Preview evidence").click();
  await expect(page.locator("#assist-A3")).toContainText(
    "I checked the closing report.",
  );
  await expect(page.locator("#assist-A5")).toContainText(
    "My supervisor signed off.",
  );
  await expect(
    page.locator("#assist-A1,#assist-J1,#assist-A2,#assist-A4"),
  ).toHaveCount(0);
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 720 });
  const citation = page.locator("#assist-A3 .assist-cite");
  const lines = await citation.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getClientRects().length;
  });
  expect(lines).toBe(1);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize(viewport);
  expect(posted.map((p) => p.action)).toEqual(["preview"]);
  const approve = page.getByRole("checkbox", {
    name: /reviewed this material/,
  });
  const consent = page.getByRole("checkbox", { name: /separate consent/ });
  const send = button("Ask the assistant");
  await approve.check();
  await expect(send).toBeDisabled();
  await consent.check();
  await select("Provider").selectOption("openai");
  await select("Provider").selectOption("qwen");
  await expect(approve).not.toBeChecked();
  await expect(consent).not.toBeChecked();
  await approve.check();
  await consent.check();
  const include = (id) =>
    page.getByRole("checkbox", {
      name: "Include " + id + " in this request",
    });
  await include("A5").uncheck();
  await expect(page.locator("#assist-A5")).toContainText(
    "Local only · excluded",
  );
  await expect(approve).not.toBeChecked();
  await expect(consent).not.toBeChecked();
  await include("A3").uncheck();
  await expect(page.getByText(/No candidate turns selected/)).toBeVisible();
  await expect(send).toHaveCount(0);
  await include("A3").check();
  await expect(
    page.getByText(/1 of 2 candidate excerpts selected/),
  ).toBeVisible();
  await expect(send).toBeDisabled();
  await approve.check();
  await consent.check();
  await send.click();
  const turn = page.locator(".assist-turn");
  await expect(turn).toContainText("Listen for");
  await expect(turn).toContainText("A3 · v1 · 0:00.45");
  await expect(
    turn.getByRole("link", { name: "Open source A3" }),
  ).toHaveAttribute(
    "href",
    "?view=interviews&id=" + clip.id + "&t=0.45&revision=1",
  );
  expect(posted.map((p) => p.action)).toEqual([
    "preview",
    "preview",
    "preview",
    "preview",
    "authorize",
    "ask",
  ]);
  await expect(turn).not.toContainText("My supervisor signed off.");
  expect(posted.at(-1)).toMatchObject({
    workflow: "interview-debrief",
    interviewTurns: ["A3"],
    provider: "qwen",
    confirm: true,
    interviewConsent: true,
    people: [
      { id: clip.person, interview: { id: clip.id, version: 1, part: 0 } },
    ],
  });
  expect(await page.evaluate(() => window.notes.length)).toBe(0);
  await button("Copy notes").click();
  await expect(page.getByText(/Notes and source links copied/)).toBeVisible();
  const [notes] = await page.evaluate(() => window.notes);
  expect(notes).toContain("[A3 · v1 · 0:00.45] I checked the closing report.");
  expect(notes).toContain("Interview question");
  expect(notes).toContain("Listen for");
  expect(notes).toContain("t=0.45&revision=1");
  expect(notes).not.toMatch(
    /Private|Casey Yan|Fictional store|approval|token|supervisor/,
  );
  expect(posted.at(-1).action).toBe("preview");
  expect(posted.at(-1).interviewTurns).toEqual(["A3"]);
  await button("Follow up on A3").click();
  await expect(page.locator("#assist-A3")).toBeVisible();
  await expect(page.locator("#assist-A5,#assist-J1")).toHaveCount(0);
  await expect(approve).not.toBeChecked();
  await expect(consent).not.toBeChecked();
  await page.setViewportSize({ width: 375, height: 812 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const withdraw = await api.post("/api/interviews", {
    data: {
      action: "withdraw",
      id: clip.id,
      version: clip.version,
      confirm: true,
      reason: "Fictional consent withdrawn",
    },
  });
  expect(withdraw.status()).toBe(200);
  await button("Copy notes").click();
  await expect(
    page.getByText(/evidence or your access has changed/),
  ).toBeVisible();
  await expect(turn).toHaveCount(0);
  expect(await page.evaluate(() => window.notes.length)).toBe(1);
  expect(posted.filter((p) => p.action === "ask")).toHaveLength(1);
});

test("a withheld debrief offers a clearly local question without a fabricated result or automatic retry", async ({
  page,
  baseURL,
}) => {
  await page
    .context()
    .addCookies([{ url: baseURL, name: "talent_language", value: "en" }]);
  const clip = await reviewedClip(page.request, 1);
  await page.goto("/?view=interviews&id=" + clip.id);
  await page
    .getByRole("link", { name: "Interview debrief and follow-up" })
    .click();
  await page.getByRole("combobox", { name: "Provider" }).selectOption("qwen");
  const actions = [];
  await page.route("**/api/assistant", async (route) => {
    const action = route.request().postDataJSON().action;
    actions.push(action);
    if (action !== "ask") return route.continue();
    return route.fulfill({
      status: 502,
      json: { error: "Unverified test reply withheld." },
    });
  });
  await page.getByRole("button", { name: "Preview evidence" }).click();
  const material = page.getByRole("checkbox", {
    name: /reviewed this material/,
  });
  const transcript = page.getByRole("checkbox", { name: /separate consent/ });
  const ask = page.getByRole("button", { name: "Ask the assistant" });
  await material.check();
  await transcript.check();
  await ask.click();
  const local = page.locator("#assist-local-prompt");
  await expect(local).toContainText("Local prompt · No verified AI reply");
  await expect(local).toContainText("preset question");
  await expect(local).toBeFocused();
  await expect(page.getByText("Unverified test reply withheld.")).toBeVisible();
  await expect(page.locator(".assist-turn,.assist-copy")).toHaveCount(0);
  await expect(material).not.toBeChecked();
  await expect(transcript).not.toBeChecked();
  await expect(ask).toBeDisabled();
  expect(actions).toEqual(["preview", "authorize", "ask"]);
  await page.getByRole("button", { name: "Preview evidence" }).click();
  await expect(local).toHaveCount(0);
});

test("the Traditional Chinese profile link opens preparation, separates brief and profile, and clears the turn on a task change", async ({
  page,
}) => {
  const { person, opening } = await sample(page.request);
  await page.goto("/?view=talents&person=" + person);
  const link = page.getByRole("link", { name: "準備面試", exact: true });
  await expect(link).toHaveAttribute(
    "href",
    "?view=assistant&opening=" +
      opening +
      "&person=" +
      person +
      "&workflow=interview-prep",
  );
  await link.click();
  const task = page.getByRole("combobox", { name: "助理工作" });
  await expect(task).toHaveValue("interview-prep");
  await page.getByRole("combobox", { name: "供應商" }).selectOption("qwen");
  await page.getByRole("button", { name: "預覽本機資料" }).click();
  await expect(page.locator("#assist-J1")).toHaveCount(1);
  await expect(page.locator("#assist-A1")).toHaveCount(1);
  await expect(page.getByRole("checkbox", { name: /另獲同意/ })).toHaveCount(0);
  await page.getByRole("checkbox", { name: /我已核對內容/ }).check();
  await page.getByRole("button", { name: "交給 AI 整理" }).click();
  await expect(page.locator(".assist-answer")).toHaveCount(2);
  await expect(page.locator(".assist-turn")).toContainText("聆聽重點");
  await expect(page.getByRole("link", { name: "開啟引用 A1" })).toHaveAttribute(
    "href",
    "?view=talents&person=" + person,
  );
  await task.selectOption("interview-debrief");
  await expect(page.locator(".assist-turn")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "預覽本機資料" }),
  ).toBeDisabled();
});

test("the help card selects guided preparation and a restored organisation needs a new session and approvals", async ({
  page,
  baseURL,
}) => {
  await page
    .context()
    .addCookies([{ url: baseURL, name: "talent_language", value: "en" }]);
  const { opening, person } = await sample(page.request);
  await page.goto("/?view=assistant&opening=" + opening + "&person=" + person);
  await page.getByRole("button", { name: /Prepare for an interview/ }).click();
  await expect(
    page.getByRole("combobox", { name: "Assistant task" }),
  ).toHaveValue("interview-prep");
  await expect(page.getByRole("combobox", { name: "Candidate A" })).toHaveValue(
    person,
  );

  // The disposable copy includes identical record IDs, users and saved
  // sessions. Each organisation must still sign in independently.
  const db = browserWorkspace();
  const session = login(db, "lead", "NorthPier-demo");
  const snapshot = db.serialize();
  db.close();
  const workspace = process.env.TALENT_TEST_WORKSPACE;
  const clone = await mkdtemp(path.resolve("data", workspace + "-copy-"));
  const profiles = [
    { id: "first", name: "First", workspace },
    { id: "second", name: "Second", workspace: path.basename(clone) },
  ];
  const registry = path.resolve("data", workspace, "organizations.json");
  let registered = false;
  try {
    await writeFile(path.join(clone, "portfolio.sqlite"), snapshot);
    await writeFile(registry, JSON.stringify(profiles), { flag: "wx" });
    registered = true;
    await page.context().addCookies(
      profiles.map(({ id }) => ({
        url: baseURL,
        name: "talent_org_" + id,
        value: session,
      })),
    );
    const request = (org, data = {}) =>
      page.request.post("/api/assistant", {
        headers: { "x-talent-organization": org },
        data: {
          action: "preview",
          opening,
          people: [{ id: person }],
          workflow: "interview-prep",
          language: "en",
          question: "",
          ...data,
        },
      });
    expect((await request("second")).status()).toBe(401);
    const signIn = await page.request.post("/api/workspace", {
      headers: { "x-talent-organization": "second" },
      data: { action: "login", user: "lead", password: "NorthPier-demo" },
    });
    expect(signIn.status()).toBe(200);
    const first = await (await request("first")).json();
    const second = await (await request("second")).json();
    expect(first.token).toMatch(/^[0-9a-f]{64}$/);
    expect(first.token).not.toEqual(second.token);
    expect(first.sources.map((s) => s.text)).toEqual(
      second.sources.map((s) => s.text),
    );
    expect(first.sources[0].pin).not.toEqual(second.sources[0].pin);
    const authorization = {
      action: "authorize",
      confirm: true,
      model: "Qwen/Qwen4-35B-A3B",
      provider: "qwen",
      token: first.token,
    };
    const permission = await request("first", authorization);
    expect(permission.status()).toBe(200);
    expect((await request("second", authorization)).status()).toBe(409);
    const { approval } = await permission.json();
    expect(
      (
        await request("second", {
          ...authorization,
          action: "ask",
          token: second.token,
          approval,
        })
      ).status(),
    ).toBe(409);
    const { id, pin, text } = first.sources[0];
    expect(
      (await request("second", { focus: { id, pin, quote: text } })).status(),
    ).toBe(409);
  } finally {
    if (registered) await rm(registry);
    await rm(clone, { recursive: true });
  }
});
