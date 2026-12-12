import test from "node:test";
import assert from "node:assert/strict";
import { askModel, providerOptions } from "../lib/assistant-models.mjs";

// Exercise both pi-ai protocol adapters with an in-process transport only.
// Never resolve or contact an operator's account when running the tests.
const env = {
  OPENAI_API_KEY: "fictional-openai",
  OPENCODE_API_KEY: "fictional-go",
  QWEN_BASE_URL: "http://127.0.0.1:8000/v1",
  QWEN_API_KEY: "fictional-qwen",
};
const preview = {
  question: "請分別整理兩位人選的工作經驗。",
  subjects: [
    { id: "A", name: "Sample Ada" },
    { id: "B", name: "Sample Bea" },
  ],
  sources: [
    {
      id: "J1",
      kind: "opening",
      text: "店舖主管",
      link: { params: { id: "private-opening-id" } },
    },
    {
      id: "A1",
      kind: "profile",
      text: "顧客服務經驗",
      label: "private-source-label",
    },
    {
      id: "B2",
      kind: "interview",
      speaker: "candidate",
      text: "負責管理存貨",
      label: "private-title",
    },
  ],
};
const rows = [
  {
    subject: "A",
    source: "A1",
    quote: "顧客服務",
    answer: "有前線服務經驗，帶隊分工有待核實。",
    question: "可否舉例說明如何安排團隊分工？",
  },
  {
    subject: "B",
    source: "B2",
    quote: "管理存貨",
    answer: "曾負責存貨管理，工作範圍有待核實。",
    question: "請描述上次盤點的實際分工？",
  },
];

function stream(provider, text) {
  const events =
    provider === "openai"
      ? [
          {
            type: "response.output_item.done",
            output_index: 0,
            item: {
              id: "msg_01",
              type: "message",
              content: [{ type: "output_text", text }],
            },
          },
          {
            type: "response.completed",
            response: { id: "resp_01", status: "completed", output: [] },
          },
        ]
      : [
          {
            id: "chat_01",
            choices: [
              {
                index: 0,
                delta: { role: "assistant", content: text },
                finish_reason: "stop",
              },
            ],
          },
        ];
  return new Response(
    events.map((event) => "data: " + JSON.stringify(event) + "\n\n").join("") +
      "data: [DONE]\n\n",
    { headers: { "Content-Type": "text/event-stream" } },
  );
}

test("the SDK menu never exposes keys or confuses provider configuration with model entitlement", () => {
  const options = providerOptions(env);
  assert.deepEqual(
    options.map((p) => p.id),
    ["openai", "opencode-go", "qwen"],
  );
  assert.ok(options.every((p) => p.configured && p.models.length >= 1));
  assert.ok(!JSON.stringify(options).includes("fictional"));
  assert.ok(providerOptions({}).every((p) => !p.configured));
});

for (const { id: provider, models } of providerOptions(env)) {
  test(
    "pi-ai " +
      provider +
      " uses the selected official route and the reviewed context only",
    async () => {
      for (const model of models) {
        const requests = [];
        const result = await askModel(
          preview,
          {
            provider,
            model,
            apiKey: "illegal-override",
            baseUrl: "https://example.invalid/",
          },
          {
            env,
            fetch: async (url, options) => {
              requests.push({ url, options });
              return stream(provider, JSON.stringify({ rows }));
            },
          },
        );
        assert.equal(requests.length, 1);
        const { url, options } = requests[0];
        const openai = provider === "openai";
        assert.equal(
          String(url),
          openai
            ? "https://api.openai.com/v1/responses"
            : provider === "qwen"
              ? "http://127.0.0.1:8000/v1/chat/completions"
              : "https://opencode.ai/inference/go/openai/v1/chat/completions",
        );
        assert.equal(
          new Headers(options.headers).get("authorization"),
          "Bearer " +
            (openai
              ? env.OPENAI_API_KEY
              : provider === "qwen"
                ? env.QWEN_API_KEY
                : env.OPENCODE_API_KEY),
        );
        const payload = JSON.parse(options.body);
        assert.equal(payload.model, model);
        if (openai) assert.equal(payload.store, false);
        assert.match(options.body, /管理存貨/);
        assert.doesNotMatch(
          options.body,
          /private-|fictional-|illegal-override|Sample Ada|Sample Bea/,
        );
        assert.deepEqual(result, { provider, model, rows });
      }
    },
  );
}

const choice = { provider: "opencode-go", model: "glm-5.3-flash" };
test("unconfigured, unsupported, disallowed and malformed requests never produce a completion", async () => {
  let calls = 0;
  const fetch = async () => {
    calls++;
    throw Error("forbidden");
  };
  await assert.rejects(askModel(preview, choice, { env: {}, fetch }), {
    status: 503,
  });
  for (const bad of [
    { ...choice, provider: "__proto__" },
    { ...choice, model: "gpt-5.4-mini" },
  ])
    await assert.rejects(askModel(preview, bad, { env, fetch }), {
      status: 422,
    });
  await assert.rejects(
    askModel({ ...preview, question: "Which person should I hire?" }, choice, {
      env,
      fetch,
    }),
    { status: 422 },
  );
  assert.equal(calls, 0);
});

test("invalid citations, fabricated quotes, decisions, and missing subjects are withheld", async () => {
  for (const value of [
    "invalid json",
    JSON.stringify({ rows: [rows[0]] }),
    ...[
      { source: "A9" },
      { source: "B2", quote: "管理存貨" },
      { quote: "發明的履歷" },
      { answer: "首選 A，建議聘用。" },
      { question: "是否應按年齡評分？" },
      { answer: "fictional-go" },
    ].map((patch) =>
      JSON.stringify({ rows: [{ ...rows[0], ...patch }, rows[1]] }),
    ),
  ])
    await assert.rejects(
      askModel(preview, choice, {
        env,
        fetch: async () => stream(choice.provider, value),
      }),
      { status: 502 },
    );
});

test("upstream failure is redacted and never retried or rerouted", async () => {
  let calls = 0;
  await assert.rejects(
    askModel(preview, choice, {
      env,
      fetch: async () => {
        calls++;
        return new Response("fictional-go should not be echoed", {
          status: 503,
        });
      },
    }),
    (err) => err.status === 502 && !err.message.includes("fictional-go"),
  );
  assert.equal(calls, 1);
});

test("language changes the instructions while the SDK only sees the approved excerpts", async () => {
  for (const language of ["en", "zh-HK"]) {
    let body;
    const source = {
      ...preview.sources[1],
      pin: "private-snapshot",
      text: "顧客服務",
    };
    const result = await askModel(
      {
        language,
        subjects: [preview.subjects[0]],
        question: "Please check this quote.",
        sources: [preview.sources[0], source],
        history: [{ answer: "private-prior-turn" }],
      },
      choice,
      {
        env,
        fetch: async (_url, options) => {
          body = JSON.parse(options.body);
          const row =
            language === "en"
              ? {
                  ...rows[0],
                  answer: "The scope is unclear.",
                  question: "What did you do?",
                }
              : rows[0];
          return stream(choice.provider, JSON.stringify({ rows: [row] }));
        },
      },
    );
    assert.match(
      body.messages[0].content,
      language === "en"
        ? /professional English/
        : /Hong Kong Traditional Chinese/,
    );
    assert.equal(body.messages.length, 2);
    assert.doesNotMatch(JSON.stringify(body), /private-|Sample Ada|管理存貨/);
    assert.equal(result.rows[0].quote, "顧客服務");
    assert.ok(result.rows[0].question.endsWith(language === "en" ? "?" : "？"));
  }
});

for (const { id: provider, models } of providerOptions(env)) {
  test(
    provider +
      " non-candidate statements are never sent and the SDK reply cannot cite them as evidence",
    async () => {
      const choice = { provider, model: models[0] };
      for (const speaker of ["interviewer", "unidentified", undefined]) {
        const local = {
          id: "B3",
          kind: "interview",
          speaker,
          text: "private-local-transcript",
        };
        const scoped = { ...preview, sources: [...preview.sources, local] };
        let requestText;
        const transport = (reply) => async (_url, options) => {
          requestText = options.body;
          return stream(choice.provider, JSON.stringify({ rows: reply }));
        };
        const forged = [
          rows[0],
          { ...rows[1], source: local.id, quote: local.text },
        ];
        await assert.rejects(
          askModel(scoped, choice, { env, fetch: transport(forged) }),
          { status: 502 },
        );
        assert.doesNotMatch(requestText, /private-local-transcript|B3/);
        const valid = await askModel(scoped, choice, {
          env,
          fetch: transport(rows),
        });
        assert.equal(valid.rows[1].source, "B2");
        assert.match(requestText, /負責管理存貨/);
      }
    },
  );
}

test("local-only demo ignores configured credentials for all providers and never calls the transport", async () => {
  const local = { ...env, TALENT_DEMO_LOCAL_ONLY: "1", TALENT_DEMO_CLOUD: "1" };
  const menu = providerOptions(local);
  assert.ok(menu.every((p) => p.demoLocalOnly && !p.configured));
  let calls = 0;
  for (const { id: provider, models } of menu) {
    await assert.rejects(
      askModel(
        preview,
        { provider, model: models[0] },
        {
          env: local,
          fetch: async () => {
            calls++;
            throw Error("unexpected request");
          },
        },
      ),
      { status: 403 },
    );
  }
  assert.equal(calls, 0);
  assert.ok(
    providerOptions({ ...env, TALENT_DEMO_LOCAL_ONLY: "0" }).every(
      (p) => p.configured,
    ),
  );
});
