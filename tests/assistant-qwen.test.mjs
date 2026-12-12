import test from "node:test";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import assert from "node:assert/strict";
import { setup } from "./support.mjs";
import { assistantFixture } from "./assistant-fixture.mjs";
import {
  previewEvidence,
  authorizeEvidence,
  approvedEvidence,
} from "../lib/assistant.mjs";
import { askModel, providerOptions } from "../lib/assistant-models.mjs";
import { benchmark } from "../scripts/benchmark-assistant.mjs";

const model = "Qwen/Qwen4-35B-A3B";
const selection = { provider: "qwen", model };
const preview = {
  subjects: [{ id: "J", name: "Stock coordinator" }],
  sources: [
    { id: "J1", kind: "opening", text: "Reconcile weekly stock counts" },
  ],
  question: "What should we clarify?",
};
const option = (env) => providerOptions(env).find((p) => p.id === "qwen");

function configure(t, url) {
  const values = {
    QWEN_BASE_URL: url,
    QWEN_MODEL: "",
    QWEN_API_KEY: "",
    TALENT_DEMO_LOCAL_ONLY: "0",
  };
  for (const [k, v] of Object.entries(values)) {
    const old = process.env[k];
    process.env[k] = v;
    t.after(() => {
      if (old === undefined) delete process.env[k];
      else process.env[k] = old;
    });
  }
}

test("only explicit private Qwen endpoints are selectable and no connection details reach the menu", async () => {
  const good = {
    QWEN_BASE_URL: "http://localhost:8000/v1/",
    QWEN_MODEL: "Qwen/custom-alias",
    QWEN_API_KEY: "private-secret",
  };
  for (const host of [
    "localhost",
    "127.0.0.1",
    "10.1.0.2",
    "172.16.0.1",
    "172.31.2.3",
    "192.168.3.4",
    "[::1]",
    "[fd10::11]",
  ]) {
    const menu = option({
      ...good,
      QWEN_BASE_URL: "https://" + host + ":8000/v1/",
    });
    assert.deepEqual(menu, {
      id: "qwen",
      label: "Qwen",
      configured: true,
      demoLocalOnly: false,
      models: ["Qwen/custom-alias"],
    });
  }
  const disabled = option({ ...good, TALENT_DEMO_LOCAL_ONLY: "1" });
  assert.equal(disabled.configured, false);
  assert.deepEqual(disabled.models, [model]);
  let calls = 0;
  for (const env of [
    {},
    ...[
      "https://example.invalid/v1",
      "http://10.2.3.4.example.invalid/v1",
      "http://172.32.0.1/v1",
      "http://169.254.169.254/v1",
      "http://[::ffff:169.254.169.254]/v1",
      "file:///v1",
      "http://user:token@127.0.0.1/v1",
      "http://127.0.0.1/v1/chat/completions",
      "http://127.0.0.1/v1?key=secret",
      "http://localhost/v1#frag",
    ].map((QWEN_BASE_URL) => ({ ...good, QWEN_BASE_URL })),
    { ...good, QWEN_MODEL: "../../private/model" },
    { ...good, QWEN_API_KEY: "x\r\nFake: true" },
  ]) {
    assert.equal(option(env).configured, false);
    await assert.rejects(
      askModel(
        preview,
        { ...selection, baseUrl: good.QWEN_BASE_URL },
        {
          env,
          fetch: async () => {
            calls++;
          },
        },
      ),
      { status: 503 },
    );
  }
  assert.equal(calls, 0);
});

test("Qwen ignores client credentials and host overrides, refuses redirects and never falls back", async () => {
  let calls = 0;
  const env = {
    QWEN_BASE_URL: "http://localhost:8200/v1/",
    QWEN_MODEL: "qwen4-custom",
    OPENAI_API_KEY: "unrelated-key",
    OPENCODE_API_KEY: "unrelated-go",
  };
  let wire;
  const fetch = async (url, options) => {
    calls++;
    wire = { url: String(url), options };
    return Response.redirect("https://example.invalid/", 307);
  };
  await assert.rejects(askModel(preview, selection, { env, fetch }), {
    status: 422,
  });
  assert.equal(calls, 0);
  const body = {
    provider: "qwen",
    model: "qwen4-custom",
    baseUrl: "https://example.invalid/v1",
    apiKey: "client-key",
    headers: { "x-exfiltrate": "bad" },
  };
  await assert.rejects(
    askModel(preview, body, { env, fetch }),
    (error) =>
      error.status === 502 && !/8200|client-key|unrelated/i.test(error.message),
  );
  assert.equal(calls, 1);
  assert.equal(wire.url, "http://127.0.0.1:8200/v1/chat/completions");
  assert.equal(wire.options.redirect, "error");
  assert.equal(wire.options.headers.has("authorization"), false);
  assert.equal(wire.options.headers.has("x-exfiltrate"), false);
  assert.equal(JSON.parse(wire.options.body).model, env.QWEN_MODEL);
  assert.doesNotMatch(
    wire.options.body,
    /client-key|unrelated|example\.invalid/,
  );
});

test("a Qwen approval pins the operator’s endpoint as well as model and session", (t) => {
  configure(t, "http://127.0.0.1:8100/v1");
  const { db, add } = setup();
  t.after(() => db.close());
  const input = {
    ...selection,
    opening: add(),
    people: [],
    question: "What is the brief?",
  };
  const session = "fictional";
  const { token } = previewEvidence(db, "lead", input, session);
  const confirmed = { ...input, token, confirm: true };
  const request = {
    ...confirmed,
    ...authorizeEvidence(db, "lead", confirmed, session),
  };
  assert.equal(approvedEvidence(db, "lead", request, session).token, token);
  assert.throws(
    () =>
      approvedEvidence(
        db,
        "lead",
        { ...request, provider: "openai", model: "gpt-5.4-mini" },
        session,
      ),
    { status: 409 },
  );
  process.env.QWEN_BASE_URL = "http://127.0.0.1:8210/v1";
  assert.throws(() => approvedEvidence(db, "lead", request, session), {
    status: 409,
  });
  process.env.QWEN_MODEL = "another-alias";
  assert.throws(() => approvedEvidence(db, "lead", request, session), {
    status: 422,
  });
  process.env.QWEN_BASE_URL = "";
  assert.throws(() => authorizeEvidence(db, "lead", confirmed, session), {
    status: 503,
  });
});

test("the benchmark exercises the full Pi conversation and reports only scores, usage and timing", async (t) => {
  const fixture = await assistantFixture();
  t.after(() => fixture.close());
  configure(t, fixture.url);
  const report = await benchmark({ provider: "qwen", repetitions: 2 });
  assert.equal(report.passed, true);
  assert.equal(report.attempted, 8);
  assert.equal(report.requestedModel, model);
  assert.equal(report.responses, 8);
  assert.equal(report.validated, 8);
  assert.equal(fixture.calls(), 8);
  assert.equal(report.successful, 8);
  assert.equal(report.citations, 10);
  assert.equal(report.rows, 10);
  assert.equal(report.usageSamples, 8);
  assert.equal(report.totalTokens, 800);
  assert.ok(
    report.cases
      .flatMap((c) => c.samples)
      .every(
        (s) => Number.isFinite(s.firstTextMs) && s.firstTextMs <= s.elapsedMs,
      ),
  );
  assert.ok(Object.values(report.guards).every(Boolean));
  assert.deepEqual(
    report.cases.map((c) => c.language),
    ["en", "zh-HK", "en", "zh-HK"],
  );
  assert.ok(
    report.cases.every((c) => c.p95Ms >= c.medianMs && c.samples.length === 2),
  );
  assert.doesNotMatch(
    JSON.stringify(report),
    /Fictional evidence|NEVER_SEND|Fictional Person|127\.0\.0\.1|核對|Stock coordinator|chat_template_kwargs/,
  );
  process.env.TALENT_DEMO_LOCAL_ONLY = "1";
  assert.equal((await benchmark({ provider: "qwen" })).attempted, 0);
  await assert.rejects(benchmark({ provider: "openai" }));
  assert.equal(fixture.calls(), 8);
});

test("transport errors, unsupported output and wrong model IDs cannot count as successful or fast samples", async (t) => {
  configure(t, "http://127.0.0.1:8100/v1");
  for (const [reason, transport] of [
    [
      "transport",
      async () => {
        throw Error("simulated failure");
      },
    ],
    ["invalid-output", async () => completion("not JSON")],
    ["model-mismatch", async () => completion("{}", "unexpected-model")],
  ]) {
    const report = await benchmark({ provider: "qwen", transport });
    assert.equal(report.passed, false);
    assert.equal(report.attempted, 4);
    assert.equal(report.responses, reason === "transport" ? 0 : 4);
    assert.equal(report.validated, 0);
    assert.equal(report.successful, 0);
    assert.equal(report.medianMs, null);
    assert.equal(report.p95Ms, null);
    assert.ok(
      report.cases.every(
        (c) =>
          c.medianMs === null &&
          c.p95Ms === null &&
          c.samples[0].error === reason,
      ),
    );
    assert.doesNotMatch(
      JSON.stringify(report),
      /unexpected-model|simulated failure|not JSON/,
    );
  }
});

function completion(content, reported = model) {
  const event = {
    model: reported,
    choices: [
      {
        index: 0,
        delta: { role: "assistant", content },
        finish_reason: "stop",
      },
    ],
  };
  return new Response(
    "data: " + JSON.stringify(event) + "\n\ndata: [DONE]\n\n",
    { headers: { "content-type": "text/event-stream" } },
  );
}

test("wrong-language replies are withheld before scoring, and inaccurate facts with short quotes fail the benchmark", async (t) => {
  configure(t, "http://127.0.0.1:8100/v1");
  const review = [];
  const report = await benchmark({
    provider: "qwen",
    review: (s) => review.push(s),
    transport: async (_url, request) => {
      const { messages } = JSON.parse(request.body);
      const { subjects, sources } = JSON.parse(messages[1].content);
      const rows = subjects.map((subject) => {
        const own = sources.filter((s) => s.id.startsWith(subject));
        const source = own.find((s) => s.kind === "interview") || own[0];
        const answers = {
          opening: "每週核對兩間分店的存貨 abc",
          profile:
            subject === "A"
              ? "此人每週核對兩間分店的存貨。"
              : "此人每月核對六間分店的存貨。",
          interview: "The candidate checked eleven return slips.",
          application: "申请记录仅能证明已申请，无法核实具体经验。",
        };
        const zh = source.kind === "application" || source.kind === "profile";
        return {
          subject,
          source: source.id,
          // Supply a meaningful but inadequate excerpt, so the frequency and
          // count controls still reach the independent benchmark checks.
          quote: source.text.match(/\p{Script=Han}{2,4}|[a-z]{5,10}/iu)[0],
          answer: answers[source.kind],
          question:
            source.kind === "application"
              ? "What evidence could we check?"
              : zh
                ? "實際參與了哪些工作？"
                : "How was the work shared?",
        };
      });
      return completion(JSON.stringify({ rows }));
    },
  });
  assert.equal(report.passed, false);
  assert.equal(report.validated, 2);
  assert.equal(report.successful, 0);
  assert.equal(report.citations, 0);
  assert.equal(report.p95Ms, null);
  assert.equal(review.length, 2);
  const [opening, comparison, interview, gap] = report.cases.map(
    (c) => c.samples[0],
  );
  for (const failed of [opening, gap]) {
    assert.equal(failed.error, "invalid-output");
    assert.equal(failed.validated, false);
    assert.equal(failed.checks, undefined);
  }
  for (const invalid of [comparison, interview]) {
    assert.equal(invalid.checks.language, true);
    assert.equal(invalid.checks.facts, false);
    assert.equal(invalid.checks.citations, false);
  }
  assert.ok(review.every((r) => !r.checks.citations));
  assert.doesNotMatch(JSON.stringify(report), /abc|eleven|核对|每週|申请/);
});

test("CLI review output is opt-in, separate from the score report, and cannot overwrite any file", async (t) => {
  const fixture = await assistantFixture();
  t.after(() => fixture.close());
  configure(t, fixture.url);
  const dir = mkdtempSync(join(tmpdir(), "assistant-review-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const review = join(dir, "fictional.json");
  const run = (path) =>
    promisify(execFile)(process.execPath, [
      "scripts/benchmark-assistant.mjs",
      "--provider",
      "qwen",
      "--review-file",
      path,
    ]);
  const { stdout } = await run(review);
  const report = JSON.parse(stdout);
  assert.equal(report.successful, 4);
  assert.doesNotMatch(
    stdout,
    /Fictional|stock counts|return slips|127\.0|NEVER_SEND/,
  );
  const text = readFileSync(review, "utf8");
  const content = JSON.parse(text);
  assert.equal(content.length, 4);
  assert.match(text, /return slips/);
  assert.doesNotMatch(
    text,
    /NEVER_SEND|Fictional Person|messages|systemPrompt|token|authorization|http:/,
  );
  if (process.platform !== "win32")
    assert.equal(statSync(review).mode & 0o777, 0o600);
  await assert.rejects(run(review));
  await assert.rejects(run("not-an-absolute-file.json"));
  await assert.rejects(run(join(process.cwd(), "unsafe-review.json")));
  assert.equal(readFileSync(review, "utf8"), text);
  assert.equal(fixture.calls(), 4);
});
