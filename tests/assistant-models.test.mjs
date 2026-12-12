import test from "node:test";
import { stream } from "./assistant-fixture.mjs";
import assert from "node:assert/strict";
import { askModel, providerOptions } from "../lib/assistant-models.mjs";

// Exercise both pi-ai protocol adapters with an in-process transport only.
// Never resolve or contact an operator's account when running the tests.
const env = {
  OPENAI_API_KEY: "fictional-openai",
  OPENAI_ORG_ID: "fictional-organization",
  OPENAI_PROJECT_ID: "fictional-project",
  OPENCODE_API_KEY: "fictional-go",
  QWEN_BASE_URL: "http://127.0.0.1:8000/v1",
  QWEN_API_KEY: "fictional-qwen",
};
const preview = {
  language: "zh-HK",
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
    question: "你如何安排團隊分工？",
  },
  {
    subject: "B",
    source: "B2",
    quote: "管理存貨",
    answer: "曾負責存貨管理，工作範圍有待核實。",
    question: "請描述上次盤點的實際分工？",
  },
];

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
        const headers = new Headers(options.headers);
        assert.equal(options.redirect, "error");
        assert.equal(headers.get("openai-organization"), openai ? env.OPENAI_ORG_ID : null);
        assert.equal(headers.get("openai-project"), openai ? env.OPENAI_PROJECT_ID : null);
        assert.deepEqual([...headers.keys()].sort(), [
          "accept", "authorization", "content-type",
          ...(openai ? ["openai-organization", "openai-project"] : []),
        ]);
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
      { quote: preview.sources[1].text[0] },
      { answer: "候選人自述有顧客服務經驗。" },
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

const qwenChoice = { provider: "qwen", model: "Qwen/Qwen4-35B-A3B" };
function attributedReply(preview, row, inspect = () => {}) {
  return askModel(preview, qwenChoice, {
    env,
    fetch: async (_url, options) => {
      const { messages } = JSON.parse(options.body);
      inspect(messages[0].content);
      return stream("qwen", JSON.stringify({ rows: [row] }));
    },
  });
}

for (const language of ["en", "zh-HK"]) {
  test(
    language +
      " brief-only answers belong to the employer, even when a quote is exact",
    async () => {
      const en = language === "en";
      const brief = {
        language,
        subjects: [{ id: "J" }],
        sources: [
          {
            id: "J1",
            kind: "opening",
            text: "Organise weekend store coverage.",
          },
        ],
        question: en ? "What work is required?" : "這個職位有甚麼要求？",
      };
      const row = {
        subject: "J",
        source: "J1",
        quote: brief.sources[0].text,
        answer: en
          ? "The employer requires weekend store coverage."
          : "僱主要求安排週末分店人手。",
        question: en
          ? "What availability should a candidate demonstrate?"
          : "候選人需要在哪些週末當值？",
      };
      let prompt;
      const result = await attributedReply(brief, row, (value) => {
        prompt = value;
      });
      assert.equal(result.rows[0].answer, row.answer);
      assert.match(prompt, /employer's job brief/);
      assert.match(prompt, /only a role/);
      assert.match(prompt, /Omit routine disclaimers/);
      assert.doesNotMatch(
        prompt,
        /An application is|A profile records|An interview excerpt/,
      );
      if (!en) assert.match(prompt, /traditional characters throughout/);
      for (const answer of en
        ? [
            "This is a candidate statement in the job brief and has not been independently verified.",
            "The candidate stated that they manage store coverage.",
            "The employer specified this in J1.",
          ]
        : [
            "這是候選人的陳述，仍有待核實。",
            "候選人表示可以安排週末人手。",
            "僱主在 J1 列明要求。",
          ])
        await assert.rejects(attributedReply(brief, { ...row, answer }), {
          status: 502,
        });
    },
  );
}

test("an application records a process event and only a reviewed candidate excerpt warrants direct attribution", async () => {
  const brief = { id: "J1", kind: "opening", text: "Manage stock." };
  const evidence = {
    language: "en",
    subjects: [{ id: "A" }],
    question: "What is known?",
    sources: [
      brief,
      { id: "A1", kind: "application", text: "An application is on file." },
    ],
  };
  const row = {
    subject: "A",
    source: "A1",
    quote: evidence.sources[1].text,
    answer: "The application gives no evidence of inventory experience.",
    question: "How have you reconciled stock?",
  };
  let prompt;
  await attributedReply(evidence, row, (value) => {
    prompt = value;
  });
  assert.match(prompt, /application is a process event/);
  assert.match(prompt, /that row's single cited source/);
  assert.match(prompt, /Do not repeat the employer's duties/);
  assert.match(prompt, /Do not assume an unstated outcome/);
  assert.doesNotMatch(prompt, /A profile records|An interview excerpt/);
  await assert.rejects(
    attributedReply(evidence, {
      ...row,
      answer: "The applicant reported inventory experience.",
    }),
    { status: 502 },
  );
  await assert.rejects(
    attributedReply(evidence, { ...row, answer: "申請人自述有盤點經驗。" }),
    { status: 502 },
  );
  const interview = {
    ...evidence,
    sources: [
      brief,
      { id: "A1", kind: "profile", text: "Warehouse work." },
      {
        id: "A2",
        kind: "interview",
        speaker: "candidate",
        text: "I reconciled weekly inventory.",
      },
    ],
  };
  const direct = {
    ...row,
    source: "A2",
    quote: interview.sources[2].text,
    answer: "The candidate reported weekly inventory reconciliation.",
  };
  const result = await attributedReply(interview, direct, (value) => {
    prompt = value;
  });
  assert.equal(result.rows[0].answer, direct.answer);
  assert.match(prompt, /A profile records background information/);
  assert.match(prompt, /interview excerpt marked candidate/);
  assert.doesNotMatch(prompt, /An application is/);
});

test("Hong Kong output normalizes only generated prose and preserves exact source text, quotes and technical terms", async () => {
  const text = "在项目中使用 PostgreSQL 和 AWS，执行流程优化。";
  const evidence = {
    language: "zh-HK",
    subjects: [{ id: "A" }],
    question: "请核对实际工作内容。",
    sources: [
      { id: "J1", kind: "opening", text: "Data engineer" },
      { id: "A1", kind: "profile", text },
    ],
  };
  const before = structuredClone(evidence);
  const row = {
    subject: "A",
    source: "A1",
    quote: text,
    answer: "履历记录了使用 PostgreSQL 和 AWS 的经验。",
    question: "过往参与了哪些流程优化工作？",
  };
  let prompt;
  const {
    rows: [result],
  } = await attributedReply(evidence, row, (value) => {
    prompt = value;
  });
  assert.match(prompt, /必要技術術語/);
  assert.equal(result.quote, text);
  assert.match(result.answer, /履歷記錄了使用 PostgreSQL 和 AWS 的經驗/);
  assert.equal(result.question, "過往參與了哪些流程優化工作？");
  assert.deepEqual(evidence, before);
  const english = { ...evidence, language: "en" };
  const englishRow = {
    ...row,
    answer: "The profile describes work using PostgreSQL and AWS.",
    question: "Which processes did you work on?",
  };
  assert.deepEqual((await attributedReply(english, englishRow)).rows, [
    englishRow,
  ]);
  for (const [preview, wrongLanguage] of [
    [english, row],
    [english, { ...englishRow, question: row.question }],
    [english, { ...englishRow, answer: row.answer }],
    [evidence, englishRow],
  ])
    await assert.rejects(attributedReply(preview, wrongLanguage), {
      status: 502,
    });
  await assert.rejects(
    attributedReply(evidence, { ...row, quote: "在項目中使用" }),
    { status: 502 },
  );
  await assert.rejects(
    attributedReply(evidence, { ...row, answer: "建议录用此人。" }),
    { status: 502 },
  );
});
