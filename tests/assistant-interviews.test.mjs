import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./support.mjs";
import { stream } from "./assistant-fixture.mjs";
import {
  assistantOptions,
  approvedEvidence,
  authorizeEvidence,
  previewEvidence,
} from "../lib/assistant.mjs";
import { askModel, providerOptions } from "../lib/assistant-models.mjs";
import { interviewPassages } from "../lib/assistant-workflows.mjs";
import { grant } from "../lib/scope.mjs";
import {
  importInterview,
  saveTranscript,
  withdrawInterview,
} from "../lib/interviews.mjs";

const env = {
  QWEN_BASE_URL: "http://127.0.0.1:8000/v1",
  QWEN_API_KEY: "fictional-qwen",
  OPENAI_API_KEY: "fictional-openai",
  OPENCODE_API_KEY: "fictional-go",
};

const turns = [
  [
    "interviewer",
    "An interviewer asserted that the candidate managed every site.",
  ],
  [
    "candidate",
    "I matched refunds to receipts, but finance approved the report.",
  ],
  ["unidentified", "Unattributed claim of 42 percent growth."],
  ["candidate", "I did not measure the outcome after that."],
];

function segment([speakerRole, text], i) {
  return {
    start: 7 * i + 0.125,
    end: 7 * i + 5,
    // Review-time role, never a display name, determines the evidence boundary.
    speaker: "Same Name",
    speakerRole,
    text,
  };
}

function fixture(t, lines = turns) {
  const { db, add, submit } = setup();
  t.after(() => db.close());
  const opening = add("fixed", 2, {
    title: "Fictional reconciliation analyst",
    brief:
      "Reconcile receipts across eighteen outlets and explain exceptions to finance.",
  });
  for (const id of ["first", "second"]) {
    db.prepare("INSERT INTO people VALUES(?,?)").run(id, "Same Name");
    db.prepare("INSERT INTO pool_profiles VALUES(?,?,?,?)").run(
      id,
      "lead",
      id === "first" ? "Returns clerk" : "",
      id === "first" ? "Prepared a weekly returns spreadsheet." : "",
    );
    submit("application", opening, { person: id });
  }
  grant(db, "second", "opening", opening, "read");
  const bytes = Buffer.alloc(72);
  bytes.write("RIFF");
  bytes.write("WAVE", 8);
  const record = importInterview(db, "lead", {
    opening,
    person: "first",
    title: "Private recording title",
    bytes,
    consent: true,
    reviewed: true,
    segments: lines.map(segment),
  });
  const interview = { id: record.id, version: record.version, part: 0 };
  const request = {
    opening,
    language: "en",
    workflow: "interview-debrief",
    people: [{ id: "first", interview }],
    question: "",
  };
  const preview = (change = {}, actor = "lead") =>
    previewEvidence(db, actor, { ...request, ...change }, "session");
  const body = {
    ...request,
    provider: "openai",
    model: "gpt-5.4-mini",
    confirm: true,
    interviewConsent: true,
  };
  return { db, submit, opening, record, request, interview, preview, body };
}

function approved(context) {
  const { db, body, preview } = context;
  const request = { ...body, token: preview().token };
  return {
    ...request,
    ...authorizeEvidence(db, "lead", request, "session"),
  };
}

test("short names preserve ordinary words and cannot expose the suffix of a contact address", (t) => {
  const { db, preview } = fixture(t, [
    [
      "candidate",
      "Li checked online delivery policy. https://example.invalid/li/private-detail",
    ],
    ["candidate", "LI used li@team.invalid and checked the online policy."],
    ["candidate", "由陳小明核對訂單，由Li聯絡客戶。"],
  ]);
  const rename = db.prepare("UPDATE people SET name=? WHERE id='first'");
  rename.run("Li");
  const evidence = preview({ question: "Ask Li about online delivery." });
  assert.equal(evidence.question, "Ask Candidate A about online delivery.");
  assert.equal(
    evidence.sources[0].text,
    "Candidate A checked online delivery policy. [URL]",
  );
  assert.equal(
    evidence.sources[1].text,
    "Candidate A used [email] and checked the online policy.",
  );
  assert.match(evidence.sources[2].text, /由Candidate A聯絡/u);
  assert.doesNotMatch(
    JSON.stringify(evidence.sources),
    /private-detail|example\.invalid|team\.invalid/u,
  );
  rename.run("陳小明");
  assert.match(
    preview({ language: "zh-HK" }).sources[2].text,
    /由候選人 A核對訂單/u,
  );
});

test("preparation separates a role scenario from profile evidence and never turns an application into experience", (t) => {
  const { preview, interview } = fixture(t);
  const workflow = "interview-prep";
  const normal = preview({ workflow, people: [{ id: "first" }] });
  assert.deepEqual(
    normal.subjects.map((s) => s.id),
    ["J", "A"],
  );
  assert.deepEqual(
    normal.sources.map((s) => s.id),
    ["J1", "A1"],
  );
  assert.equal(normal.roleOnly, false);
  const roleOnly = preview({ workflow, people: [{ id: "second" }] });
  assert.deepEqual(
    roleOnly.subjects.map((s) => s.id),
    ["J"],
  );
  assert.equal(roleOnly.roleOnly, true);
  assert.deepEqual(
    roleOnly.sources.map((s) => s.kind),
    ["opening"],
  );
  assert.doesNotMatch(
    JSON.stringify(roleOnly),
    /Same Name|Returns clerk|applied/,
  );
  const supplemented = preview({
    workflow,
    people: [{ id: "first", interview }],
  });
  assert.deepEqual(
    supplemented.sources.map((s) => s.id),
    ["J1", "A1", "A3", "A5"],
  );
  const reader = preview({ workflow, people: [{ id: "first" }] }, "second");
  assert.equal(reader.roleOnly, true);
  assert.equal(reader.canSend, false);
  assert.throws(
    () => preview({ workflow, people: [{ id: "first" }, { id: "second" }] }),
    { status: 422 },
  );
  assert.throws(() => preview({ workflow, people: [] }), { status: 422 });
});

test("a debrief binds one reviewed version, one applicant, individual timestamps and one workflow", (t) => {
  const { preview, record, interview } = fixture(t);
  const selected = preview({ sources: [{ id: "A99", text: "Invented" }] });
  assert.deepEqual(
    selected.sources.map((s) => [s.id, s.speaker, s.localOnly]),
    [
      ["A3", "candidate", false],
      ["A5", "candidate", false],
    ],
  );
  assert.deepEqual(selected.sources[0].link, {
    view: "interviews",
    params: { id: record.id, revision: 1, t: 7.125 },
  });
  assert.doesNotMatch(
    JSON.stringify(selected),
    /Invented|every site|42 percent|Returns clerk|eighteen/,
  );
  for (const invalid of [
    { workflow: "not-a-task" },
    { workflow: "constructor" },
    { workflow: null },
    { taskId: "unrelated" },
    { people: [] },
    { people: [{ id: "first" }] },
    { people: [{ id: "first", interview }, { id: "second" }] },
  ])
    assert.throws(() => preview(invalid), { status: 422 });
  assert.throws(() => preview({ people: [{ id: "second", interview }] }), {
    status: 403,
  });
  for (const version of [undefined, 0, "1", 2])
    assert.throws(
      () =>
        preview({
          people: [{ id: "first", interview: { ...interview, version } }],
        }),
      { status: 409 },
    );
  const { id, pin } = selected.sources[1];
  const focus = { id, pin, quote: "measure the outcome" };
  const focused = preview({ focus });
  assert.deepEqual(
    focused.sources.map((s) => s.id),
    ["A5"],
  );
  assert.equal(focused.sources[0].text, focus.quote);
  assert.deepEqual(focused.sources[0].link, selected.sources[1].link);
  assert.throws(() => preview({ workflow: "interview-prep", focus }), {
    status: 409,
  });
  assert.throws(
    () => preview({ focus: { ...focus, quote: "matched refunds" } }),
    { status: 422 },
  );
});

test("passages skip unconfirmed roles and retain distinct citation IDs across page boundaries", (t) => {
  const firstPage = Array.from({ length: 12 }, (_, i) => [
    "interviewer",
    "Prompt " + i,
  ]);
  const { db, opening, record, preview, interview } = fixture(t, [
    ...firstPage,
    turns[1],
  ]);
  const options = assistantOptions(db, "lead", { opening, person: "first" });
  assert.deepEqual(
    options.interviews.map((p) => [p.part, p.candidateLines]),
    [
      [0, 0],
      [1, 1],
    ],
  );
  assert.doesNotMatch(JSON.stringify(options), /matched refunds|Prompt/);
  const passage = interviewPassages(record).find((p) => p.candidateLines);
  assert.equal(passage.part, 1);
  assert.throws(() => preview(), { status: 422 });
  const next = preview({
    people: [{ id: "first", interview: { ...interview, part: 1 } }],
  });
  assert.equal(next.sources[0].id, "A14");
  assert.equal(next.sources[0].link.params.t, record.segments[12].start);
});

test("a debrief cannot proceed on old approval after a role correction, withdrawal or lost access", (t) => {
  const context = fixture(t);
  const { db, body, opening, preview, record, interview } = context;
  const token = preview().token;
  const authorize = (changes, actor = "lead") =>
    authorizeEvidence(db, actor, { ...body, token, ...changes }, "session");
  assert.throws(() => authorize({ interviewConsent: false }), { status: 422 });
  assert.throws(() => authorize({ confirm: false }), { status: 422 });
  assert.throws(() => authorize({ workflow: "interview-prep" }), {
    status: 409,
  });
  const reader = preview({}, "second");
  assert.equal(reader.canSend, false);
  assert.throws(() => authorize({ token: reader.token }, "second"), {
    status: 403,
  });
  grant(db, "second", "opening", opening, "manage");
  const manager = preview({}, "second");
  const managed = {
    ...body,
    token: manager.token,
    ...authorize({ token: manager.token }, "second"),
  };
  grant(db, "second", "opening", opening, null);
  assert.throws(() => approvedEvidence(db, "second", managed, "session"), {
    status: 403,
  });
  const confirmed = approved(context);
  const after = saveTranscript(db, "lead", {
    id: record.id,
    version: record.version,
    reviewed: true,
    segments: record.segments.map((s, i) =>
      i === 1 ? { ...s, speakerRole: "interviewer" } : s,
    ),
  });
  assert.throws(() => approvedEvidence(db, "lead", confirmed, "session"), {
    status: 409,
  });
  const current = {
    people: [
      { id: "first", interview: { ...interview, version: after.version } },
    ],
  };
  assert.deepEqual(
    preview(current).sources.map((s) => s.id),
    ["A5"],
  );
  const dispatch = { ...body, ...current, token: preview(current).token };
  Object.assign(dispatch, authorizeEvidence(db, "lead", dispatch, "session"));
  withdrawInterview(db, "lead", {
    id: record.id,
    version: after.version,
    confirm: true,
    reason: "Test withdrawal",
  });
  assert.throws(() => approvedEvidence(db, "lead", dispatch, "session"), {
    status: 403,
  });
});

const selectedRows = [
  {
    subject: "A",
    source: "A3",
    quote: "matched refunds to receipts",
    topic: "refunds",
    focus: "checks",
  },
  {
    subject: "A",
    source: "A5",
    quote: "measure the outcome",
    topic: "the outcome",
    focus: "limits",
  },
];

for (const { id: provider, models } of providerOptions(env)) {
  test(
    provider +
      " accepts only the candidate's words and renders cited questions chronologically",
    async (t) => {
      const { preview } = fixture(t);
      for (const language of ["en", "zh-HK"]) {
        const selected = preview({ language });
        const requests = [];
        const result = await askModel(
          selected,
          { provider, model: models[0] },
          {
            env,
            fetch: async (_url, request) => {
              requests.push(request.body);
              return stream(
                provider,
                JSON.stringify({ rows: [...selectedRows].reverse() }),
              );
            },
          },
        );
        assert.equal(requests.length, 1);
        assert.doesNotMatch(
          requests[0],
          /Same Name|every site|42 percent|Private recording|Returns clerk|eighteen|revision|recording_id|session|\?view=/,
        );
        assert.match(requests[0], /matched refunds/);
        assert.deepEqual(
          result.rows.map((row) => row.source),
          ["A3", "A5"],
        );
        assert.equal(result.rows[0].quote, turns[1][1]);
        assert.equal(result.rows[1].quote, turns[3][1]);
        assert.match(result.rows[0].question, /refunds/);
        assert.match(result.rows[1].question, /the outcome/);
        assert.match(
          result.rows[1].question,
          language === "en" ? /\?$/ : /？$/,
        );
        assert.doesNotMatch(
          result.rows[1].question,
          /finance|receipts|refunds/,
        );
      }
    },
  );
}

test("no arbitrary answer, copied requirement, unsupported topic or cross-person output is displayed", async (t) => {
  const { preview } = fixture(t);
  const choice = {
    provider: "qwen",
    model: providerOptions(env).find((p) => p.id === "qwen").models[0],
  };
  const ask = (rows, evidence = preview()) =>
    askModel(evidence, choice, {
      env,
      fetch: async () => stream("qwen", JSON.stringify({ rows })),
    });
  for (const forged of [
    { subject: "B" },
    { source: "A1" },
    { source: "A2" },
    { source: "A4" },
    { topic: "the outcome" },
    { topic: "eighteen outlets" },
    { quote: "I approved the report" },
    { focus: "__proto__" },
    { answer: "Choose this candidate." },
    { question: "Is this person the best?" },
  ])
    await assert.rejects(ask([{ ...selectedRows[0], ...forged }]), {
      status: 502,
    });
  await assert.rejects(ask([selectedRows[0], selectedRows[0]]), {
    status: 502,
  });
  const prep = preview({ workflow: "interview-prep" });
  const role = {
    subject: "J",
    source: "J1",
    quote: "explain exceptions to finance",
    topic: "exceptions",
    focus: "method",
  };
  const profile = {
    subject: "A",
    source: "A1",
    quote: "weekly returns spreadsheet",
    topic: "returns",
    focus: "checks",
  };
  await assert.rejects(ask([role, profile], prep), { status: 502 });
  const result = await ask([role, profile, selectedRows[0]], prep);
  assert.deepEqual(
    result.rows.map((row) => row.source),
    ["J1", "A1", "A3"],
  );
  const short = preview({
    workflow: "interview-prep",
    people: [{ id: "second" }],
  });
  assert.equal((await ask([role], short)).rows[0].source, "J1");
});

test("a clipped number or identifier cannot enter an interview question or a local follow-up", async (t) => {
  const statement = "I processed 218 orders and checked NoSQL records.";
  const { preview } = fixture(t, [["candidate", statement]]);
  const evidence = preview();
  const { id, pin } = evidence.sources[0];
  const ask = (quote, topic) =>
    askModel(
      evidence,
      { provider: "openai", model: "gpt-5.4-mini" },
      {
        env,
        fetch: async () =>
          stream(
            "openai",
            JSON.stringify({
              rows: [
                { subject: "A", source: id, quote, topic, focus: "checks" },
              ],
            }),
          ),
      },
    );
  for (const cut of ["18 orders", "SQL records"]) {
    await assert.rejects(ask(statement, cut), { status: 502 });
    await assert.rejects(ask(cut, cut), { status: 502 });
    assert.throws(() => preview({ focus: { id, pin, quote: cut } }), {
      status: 422,
    });
  }
  const chosen = await ask(statement, "218 orders");
  assert.match(chosen.rows[0].question, /218 orders/u);
  assert.equal(
    preview({ focus: { id, pin, quote: "NoSQL records" } }).sources[0].text,
    "NoSQL records",
  );
});

test("pronouns cannot anchor questions and a denied action stays a boundary even in a shortened follow-up", async (t) => {
  const en = "I did not authorize taxi payments. I checked the receipts.";
  const zh = "我冇批准的士費用，但係我有核對單據。";
  const { preview } = fixture(t, [
    ["candidate", en],
    ["candidate", zh],
  ]);
  const ask = (selection, source, quote, topic) =>
    askModel(
      selection,
      {
        provider: "qwen",
        model: providerOptions(env).find((p) => p.id === "qwen").models[0],
      },
      {
        env,
        fetch: async (_url, request) => {
          if (selection.focus) {
            assert.doesNotMatch(
              request.body,
              /focusedLimit|did not authorize|checked the receipts/,
            );
          }
          return stream(
            "qwen",
            JSON.stringify({
              rows: [{ subject: "A", source, quote, topic, focus: "method" }],
            }),
          );
        },
      },
    );
  const english = preview();
  const chinese = preview({ language: "zh-HK" });
  await assert.rejects(ask(english, "A2", en, "I"), { status: 502 });
  await assert.rejects(ask(chinese, "A3", zh, "我"), { status: 502 });
  const { id, pin } = english.sources[0];
  const quote = "authorize taxi payments";
  const shortened = preview({ focus: { id, pin, quote } });
  for (const selection of [english, shortened]) {
    const answer = await ask(selection, id, quote, quote);
    assert.match(answer.rows[0].question, /outside your role/);
    assert.doesNotMatch(answer.rows[0].question, /step by step/);
  }
  const denied = await ask(chinese, "A3", "批准的士費用", "批准的士費用");
  assert.match(denied.rows[0].question, /職責範圍/u);
  const positive = await ask(english, "A2", en, "checked the receipts");
  assert.match(positive.rows[0].question, /step by step/);
  const positiveZh = await ask(chinese, "A3", zh, "核對單據");
  assert.match(positiveZh.rows[0].question, /按次序/u);
});

test("distinct checked topics from one answer give one source and a neutral question about responsibility", async (t) => {
  const english =
    "I logged the shipment. Our auditor checked the customs documents.";
  const chinese = "我登記咗維修申請，最後由主管覆核。";
  const { preview } = fixture(t, [
    ["candidate", english],
    ["candidate", chinese],
  ]);
  const ask = (language, rows, focus) =>
    askModel(
      preview({ language, focus }),
      {
        provider: "qwen",
        model: providerOptions(env).find((p) => p.id === "qwen").models[0],
      },
      { env, fetch: async () => stream("qwen", JSON.stringify({ rows })) },
    );
  const task = {
    subject: "A",
    source: "A2",
    quote: english,
    topic: "logged the shipment",
    focus: "method",
  };
  const check = { ...task, topic: "customs documents", focus: "limits" };
  const zhBoundary = {
    subject: "A",
    source: "A3",
    quote: chinese,
    topic: "維修申請",
    focus: "limits",
  };
  const zhAction = {
    ...zhBoundary,
    quote: "我登記咗維修申請",
    topic: "登記咗維修申請",
    focus: "checks",
  };
  for (const pair of [
    [task, check],
    [check, task],
  ]) {
    const { rows } = await ask("en", pair);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].source, "A2");
    assert.equal(rows[0].quote, english);
    assert.match(rows[0].question, /logged the shipment/);
    assert.match(rows[0].question, /who, if anyone, checked/);
  }
  const { id, pin } = preview().sources[0];
  const focus = { id, pin, quote: english };
  const follow = await ask("en", [task, check], focus);
  assert.equal(follow.rows.length, 1);
  assert.equal(follow.rows[0].quote, english);
  await assert.rejects(ask("en", [task, zhAction], focus), { status: 502 });
  const { rows } = await ask("zh-HK", [zhBoundary, task, zhAction]);
  assert.deepEqual(
    rows.map((r) => r.source),
    ["A2", "A3"],
  );
  assert.equal(rows[1].quote, chinese);
  assert.match(rows[1].question, /登記咗維修申請/u);
  assert.match(rows[1].question, /如有覆核/u);
  // Every proposal must stand on its own, even if it would not be displayed.
  for (const invalid of [
    task,
    { ...check, subject: "B" },
    { ...check, topic: "維修申請" },
    { ...check, quote: "I approved the documents." },
    { ...check, answer: "Rank the candidate." },
    { ...check, source: "A4" },
  ])
    await assert.rejects(ask("en", [task, invalid]), { status: 502 });
});

test("even a deployment without an AI provider can preview the local guide and candidate evidence", (t) => {
  const { db, preview } = fixture(t);
  db.exec(
    "CREATE TABLE community_example(fixture TEXT PRIMARY KEY); INSERT INTO community_example VALUES('north-pier-retail')",
  );
  const selected = preview();
  assert.equal(selected.canSend, false);
  assert.equal(selected.demoLocalOnly, true);
  assert.deepEqual(
    selected.sources.map((s) => s.id),
    ["A3", "A5"],
  );
});

test("apostrophe alignment recovers one original span and refuses ambiguous repeats, changed words or changed numbers", async (t) => {
  const { preview } = fixture(t, [
    ["candidate", "I checked the vendor’s invoice for 17 units."],
    ["candidate", "The vendor’s invoice was attached to the vendor’s invoice."],
  ]);
  const evidence = preview();
  const ask = (change = {}) =>
    askModel(
      evidence,
      { provider: "openai", model: "gpt-5.4-mini" },
      {
        env,
        fetch: async () =>
          stream(
            "openai",
            JSON.stringify({
              rows: [
                {
                  subject: "A",
                  source: "A2",
                  quote: "the vendor's invoice for 17 units",
                  topic: "vendor's invoice",
                  focus: "checks",
                  ...change,
                },
              ],
            }),
          ),
      },
    );
  const result = await ask();
  assert.equal(
    result.rows[0].quote,
    "I checked the vendor’s invoice for 17 units.",
  );
  assert.match(result.rows[0].question, /vendor’s invoice/);
  for (const altered of [
    { quote: "the vendor's invoice for 71 units" },
    { topic: "vendor's vouchers" },
    { source: "A3", quote: "vendor's invoice" },
  ])
    await assert.rejects(ask(altered), { status: 502 });
});

test("the same literal topic can support a role scenario and a separate profile question", async (t) => {
  const { db, preview } = fixture(t);
  db.prepare("UPDATE pool_profiles SET background=? WHERE person='first'").run(
    "I counted receipts.",
  );
  const guided = preview({
    workflow: "interview-prep",
    people: [{ id: "first" }],
  });
  const rows = [
    {
      subject: "J",
      source: "J1",
      quote: "Reconcile receipts",
      topic: "receipts",
      focus: "checks",
    },
    {
      subject: "A",
      source: "A1",
      quote: "I counted receipts.",
      topic: "receipts.",
      focus: "method",
    },
  ];
  const result = await askModel(
    guided,
    { provider: "openai", model: "gpt-5.4-mini" },
    {
      env,
      fetch: async () => stream("openai", JSON.stringify({ rows })),
    },
  );
  assert.equal(result.rows.length, 2);
  assert.match(result.rows[0].question, /brief mentions “receipts”/);
  assert.match(result.rows[1].question, /profile mentions “receipts”/);
  assert.notEqual(result.rows[0].question, result.rows[1].question);
});

test("a passage of acknowledgements prompts local clarification in either language with no provider call", async (t) => {
  const { db, preview, body } = fixture(t, [
    ["candidate", "Yes."],
    ["candidate", "I don’t know."],
    ["candidate", "我唔知。"],
    ["candidate", "謝謝！"],
  ]);
  let calls = 0;
  for (const language of ["en", "zh-HK"]) {
    const selected = preview({ language });
    assert.equal(selected.canSend, false);
    assert.match(
      selected.localClarification,
      language === "en" ? /own words/ : /自己的話/,
    );
    assert.throws(
      () =>
        authorizeEvidence(
          db,
          "lead",
          { ...body, language, token: selected.token },
          "session",
        ),
      { status: 422 },
    );
    await assert.rejects(
      askModel(selected, body, {
        env,
        fetch: () => {
          calls++;
        },
      }),
      { status: 422 },
    );
  }
  assert.equal(calls, 0);
});

test("a genuine qualification after 'no' stays available and long passages preserve complete Unicode characters", (t) => {
  const { preview } = fixture(t, [
    ["candidate", "No, another group agreed the final amount."],
  ]);
  assert.equal(preview().localClarification, undefined);
  const text = "x".repeat(3999) + "🧾" + "核對交收紀錄";
  const parts = interviewPassages({
    segments: [segment(["candidate", text], 0)],
  });
  assert.equal(parts.length, 2);
  const excerpts = parts.flatMap((p) => p.lines.map((line) => line.text));
  assert.ok(excerpts.every((s) => s.isWellFormed() && s.length <= 4000));
  assert.equal(excerpts.join(""), text);
});

test("a long answer preserves counts and masks both halves of contact details before splitting", (t) => {
  const lines = [
    "紀".repeat(3995) + "Same Name handled returns.",
    "錄".repeat(3995) + "6123 4567 was the callback number.",
    "轉".repeat(3995) + "private-address@example.invalid 經過核對。",
    "核".repeat(3999) + "218張訂單需要跟進。",
  ].map((text) => ["candidate", text]);
  const { db, opening, preview, interview, record } = fixture(t, lines);
  const options = assistantOptions(db, "lead", { opening, person: "first" });
  const boundaries = interviewPassages(record);
  assert.equal(options.interviews.length, boundaries.length);
  const text = [];
  for (const passage of options.interviews) {
    const { sources } = preview({
      people: [
        { id: "first", interview: { ...interview, part: passage.part } },
      ],
    });
    assert.deepEqual(
      sources.map((s) => s.id),
      boundaries[passage.part].lines.map((line) => "A" + (line.sequence + 2)),
    );
    for (const source of sources) {
      assert.equal(source.partial, true);
      assert.doesNotMatch(
        source.text,
        /Same|Name|6123|4567|private-address|example\.invalid/u,
      );
      text.push(source.text);
    }
  }
  assert.match(text.join("\n"), /\[redacted\]/u);
  assert.ok(text.some((line) => line.includes("218張訂單")));
});

test("per-turn consent binds the exact selected set and permanently rejects a citation to an omitted turn", async (t) => {
  const context = fixture(t);
  const { db, preview, body } = context;
  const all = preview();
  const interviewTurns = ["A5"];
  const partial = preview({ interviewTurns });
  assert.notEqual(partial.token, all.token);
  assert.equal(preview({ interviewTurns: ["A5", "A3"] }).token, all.token);
  assert.deepEqual(
    partial.sources.map((s) => [s.id, s.localOnly, !!s.omitted]),
    [
      ["A3", true, true],
      ["A5", false, false],
    ],
  );
  const original = approved(context);
  assert.throws(
    () =>
      approvedEvidence(db, "lead", { ...original, interviewTurns }, "session"),
    { status: 409 },
  );
  const selected = { ...body, interviewTurns, token: partial.token };
  assert.throws(
    () =>
      authorizeEvidence(
        db,
        "lead",
        { ...selected, interviewConsent: false },
        "session",
      ),
    { status: 422 },
  );
  Object.assign(selected, authorizeEvidence(db, "lead", selected, "session"));
  assert.equal(
    approvedEvidence(db, "lead", selected, "session").token,
    partial.token,
  );
  assert.throws(
    () =>
      approvedEvidence(
        db,
        "lead",
        { ...selected, interviewTurns: ["A3"] },
        "session",
      ),
    { status: 409 },
  );
  const excluded = partial.sources[0];
  const focus = {
    id: excluded.id,
    quote: "matched refunds",
    pin: excluded.pin,
  };
  assert.throws(() => preview({ interviewTurns, focus }), { status: 422 });
  assert.throws(() => preview({ focus }), { status: 409 });
  const allowed = partial.sources[1];
  const later = preview({
    interviewTurns,
    focus: { id: allowed.id, quote: "measure the outcome", pin: allowed.pin },
  });
  assert.deepEqual(
    later.sources.map((s) => s.id),
    ["A5"],
  );
  assert.equal(later.sources[0].partial, true);
  assert.doesNotMatch(JSON.stringify(later), /refunds|finance approved/);
  const ask = (rows) =>
    askModel(partial, body, {
      env,
      fetch: async (_url, req) => {
        const payload = JSON.stringify(JSON.parse(req.body));
        assert.doesNotMatch(
          payload,
          /A3|matched refunds|finance approved|Private recording|interviewTurns/,
        );
        assert.match(payload, /measure the outcome/);
        return stream(body.provider, JSON.stringify({ rows }));
      },
    });
  assert.equal((await ask([selectedRows[1]])).rows[0].source, "A5");
  await assert.rejects(ask([selectedRows[0]]), { status: 502 });
});

test("unchecking the final turn never falls back to transmitting the brief or profile", async (t) => {
  const { db, body, preview } = fixture(t);
  let sent = 0;
  for (const workflow of ["interview-prep", "interview-debrief"]) {
    const interviewTurns = [];
    const local = preview({ workflow, interviewTurns });
    assert.equal(local.noCandidateTurns, true);
    assert.equal(local.canSend, false);
    assert.ok(
      local.sources
        .filter((s) => s.kind === "interview")
        .every((s) => s.localOnly),
    );
    assert.throws(
      () =>
        authorizeEvidence(
          db,
          "lead",
          { ...body, workflow, interviewTurns, token: local.token },
          "session",
        ),
      { status: 422 },
    );
    await assert.rejects(
      askModel(local, body, {
        env,
        fetch: async () => {
          sent++;
        },
      }),
      { status: 422 },
    );
  }
  assert.equal(sent, 0);
});

test("turn allowlists reject forged sources, duplicates, local speakers and the wrong task", (t) => {
  const { preview } = fixture(t);
  for (const interviewTurns of [
    null,
    true,
    {},
    "A3",
    ["A2"],
    ["A4"],
    ["B3"],
    ["A3", "A3"],
    [3],
    ["J1"],
    ["A1"],
  ]) {
    assert.throws(() => preview({ interviewTurns }), { status: 422 });
  }
  for (const change of [
    { workflow: "free", interviewTurns: ["A3"] },
    { workflow: "client-intake", people: [], interviewTurns: [] },
    {
      workflow: "interview-prep",
      people: [{ id: "first" }],
      interviewTurns: ["A3"],
    },
  ])
    assert.throws(() => preview(change), { status: 422 });
});

test("excluding substantive turns leaves a local clarification when the remaining statement is only an acknowledgement", (t) => {
  const { preview } = fixture(t, [["candidate", "係呀。"], turns[1]]);
  assert.equal(preview().canSend, true);
  const selected = preview({ interviewTurns: ["A2"], language: "zh-HK" });
  assert.equal(selected.canSend, false);
  assert.match(selected.localClarification, /自己的話/);
});
