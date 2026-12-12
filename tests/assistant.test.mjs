import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./support.mjs";
import {
  assistantOptions,
  previewEvidence,
  approvedEvidence,
  authorizeEvidence,
} from "../lib/assistant.mjs";
import { grant } from "../lib/scope.mjs";
import { importInterview, saveTranscript } from "../lib/interviews.mjs";

function workspace(t) {
  const tools = setup();
  const { db, add, submit } = tools;
  t.after(() => db.close());
  const opening = add("fixed", 2, {
    title: "Fictional Planner",
    brief: "Forecast demand",
  });
  const privateOpening = add("fixed", 1, {
    title: "Hidden role",
    restricted: true,
    grantCreator: true,
  });
  const insert = (id, name, curator, headline, background) => {
    db.prepare("INSERT INTO people VALUES(?,?)").run(id, name);
    db.prepare("INSERT INTO pool_profiles VALUES(?,?,?,?)").run(
      id,
      curator,
      headline,
      background,
    );
  };
  insert(
    "a",
    "Ada Fiction",
    "lead",
    "Orders",
    "Ada Fiction handled replenishment. ada@example.test +852 2345 6789",
  );
  insert("b", "Bea Fiction", "lead", "Sales", "Managed returns");
  insert("c", "Cat Fiction", "lead", "Demand", "Privately curated only");
  submit("application", opening, { person: "a" });
  submit("application", opening, { person: "b" });
  submit("application", privateOpening, { name: "Hidden applicant" });
  const hidden = db
    .prepare("SELECT person FROM applications WHERE opening=?")
    .get(privateOpening).person;
  grant(db, "second", "opening", opening, "read");
  const input = {
    language: "zh-HK",
    provider: "openai",
    model: "gpt-5.4-mini",
    opening,
    people: [{ id: "a" }, { id: "b" }],
    question: "How does Ada Fiction handle demand?",
  };
  return { ...tools, opening, privateOpening, hidden, input };
}

function recording(db, opening, person, reviewed = true) {
  const bytes = Buffer.alloc(64);
  bytes.write("RIFF");
  bytes.write("WAVE", 8);
  return importInterview(db, "lead", {
    opening,
    person,
    bytes,
    consent: true,
    title: "Fictional interview",
    reviewed,
    segments: [
      {
        start: 4.25,
        end: 7,
        speaker: "面試官",
        text: "How do you handle orders?",
      },
      {
        start: 8.5,
        end: 13,
        speaker: "候選人",
        text: "Matched supply to demand.",
      },
      { start: 14, end: 25, speaker: "Other person", text: "X".repeat(4000) },
    ],
  });
}

test("role grants, curated-only profiles, and sibling applications keep their existing boundaries", (t) => {
  const { db, input, opening, privateOpening, hidden } = workspace(t);
  assert.deepEqual(
    assistantOptions(db, "second").openings.map((o) => o.id),
    [opening],
  );
  assert.throws(
    () => assistantOptions(db, "second", { opening: privateOpening }),
    { status: 403 },
  );
  assert.throws(
    () => previewEvidence(db, "lead", { ...input, people: [{ id: hidden }] }),
    { status: 403 },
  );
  const scoped = assistantOptions(db, "second", { opening });
  assert.equal(scoped.canSend, false);
  assert.deepEqual(
    scoped.people.map((p) => p.name),
    ["Ada Fiction", "Bea Fiction"],
  );
  assert.ok(scoped.people.every((p) => !p.profile));
  assert.throws(
    () => previewEvidence(db, "second", { ...input, people: [{ id: "c" }] }),
    { status: 403 },
  );
  const read = previewEvidence(db, "second", input, "reader");
  assert.ok(read.sources.slice(1).every((s) => s.kind === "application"));
  assert.doesNotMatch(
    JSON.stringify(read),
    /replenishment|returns|curated|Hidden/,
  );
  assert.throws(
    () =>
      approvedEvidence(
        db,
        "second",
        { ...input, token: read.token, confirm: true },
        "reader",
      ),
    { status: 403 },
  );
  assert.match(
    previewEvidence(db, "lead", { ...input, people: [{ id: "c" }] }).sources[1]
      .text,
    /curated only/,
  );
});

test("the preview uses revised brief, separate candidate evidence and no user-supplied sources", (t) => {
  const { db, input, opening, submit } = workspace(t);
  submit("revise", opening, {
    brief: "Current requirement",
    reason: "Changed",
    nextAction: "Private note",
  });
  const result = previewEvidence(db, "lead", {
    ...input,
    sources: [{ text: "Untrusted source" }],
  });
  assert.deepEqual(
    result.sources.map((s) => s.id),
    ["J1", "A1", "B1"],
  );
  assert.match(result.sources[0].text, /Current requirement/);
  assert.match(result.sources[1].text, /replenishment/);
  assert.match(result.sources[2].text, /returns/);
  assert.match(result.question, /候選人 A/);
  assert.doesNotMatch(
    JSON.stringify(result.sources),
    /Untrusted source|Forecast demand|Private note|ada@example|2345|Ada Fiction/,
  );
  assert.equal(
    previewEvidence(db, "lead", { ...input, people: [] }).sources.length,
    1,
  );
  for (const people of [
    [{ id: "a" }, { id: "a" }],
    [...input.people, { id: "c" }],
    [null],
    {},
  ])
    assert.throws(() => previewEvidence(db, "lead", { ...input, people }), {
      status: 422,
    });
});

test("a session, source, question or grant change invalidates dispatch approval", (t) => {
  const { db, input, opening } = workspace(t);
  const session = "fictional-session";
  const { token } = previewEvidence(db, "lead", input, session);
  const body = { ...input, token, confirm: true };
  Object.assign(body, authorizeEvidence(db, "lead", body, session));
  assert.equal(approvedEvidence(db, "lead", body, session).token, token);
  assert.throws(
    () => approvedEvidence(db, "lead", body, "second-tenant-session"),
    { status: 409 },
  );
  assert.throws(
    () => approvedEvidence(db, "lead", { ...body, confirm: false }, session),
    { status: 422 },
  );
  assert.throws(
    () =>
      approvedEvidence(
        db,
        "lead",
        { ...body, question: "Another question" },
        session,
      ),
    { status: 409 },
  );
  db.prepare(
    "UPDATE pool_profiles SET background='New information' WHERE person='a'",
  ).run();
  assert.throws(() => approvedEvidence(db, "lead", body, session), {
    status: 409,
  });
  grant(db, "second", "opening", opening, "manage");
  const manager = previewEvidence(db, "second", input, session);
  grant(db, "second", "opening", opening, null);
  assert.throws(
    () =>
      approvedEvidence(
        db,
        "second",
        { ...body, token: manager.token },
        session,
      ),
    { status: 403 },
  );
});

test("an excerpt includes the full duration of a speaker who is interrupted", (t) => {
  const { db, opening } = workspace(t);
  const row = recording(db, opening, "a");
  saveTranscript(db, "lead", {
    id: row.id,
    version: row.version,
    reviewed: true,
    segments: [
      {
        start: 0,
        end: 10,
        speaker: "Candidate",
        text: "I reviewed the opening checklist.",
      },
      { start: 2, end: 3, speaker: "Interviewer", text: "Go on." },
    ],
  });
  const { interviews } = assistantOptions(db, "lead", { opening, person: "a" });
  assert.deepEqual(interviews.map(({ start, end }) => [start, end]), [[0, 10]]);
});

test("reviewed interview excerpts need explicit selection, current approval and separate consent", (t) => {
  const { db, opening, input } = workspace(t);
  const reviewed = recording(db, opening, "a");
  const draft = recording(db, opening, "b", false);
  const available = (person) =>
    assistantOptions(db, "lead", { opening, person }).interviews;
  assert.equal(available("a").length, 2);
  assert.equal(available("b").length, 0);
  assert.doesNotMatch(JSON.stringify(available("a")), /Matched supply/);
  assert.doesNotMatch(
    JSON.stringify(previewEvidence(db, "lead", input)),
    /Matched supply/,
  );
  const withInterview = (person, id, part = 0) => ({
    ...input,
    people: [{ id: person, interview: { id, part } }],
  });
  assert.throws(
    () => previewEvidence(db, "lead", withInterview("b", draft.id)),
    { status: 403 },
  );
  assert.throws(
    () => previewEvidence(db, "lead", withInterview("b", reviewed.id)),
    { status: 403 },
  );
  const selected = withInterview("a", reviewed.id);
  const preview = previewEvidence(db, "lead", selected, "session");
  assert.deepEqual(
    preview.sources.slice(2).map((s) => [s.id, s.speaker, s.link.params.t]),
    [
      ["A2", "interviewer", 4.25],
      ["A3", "candidate", 8.5],
    ],
  );
  assert.match(preview.sources[3].text, /Matched supply/);
  assert.doesNotMatch(JSON.stringify(preview), /XXXX/);
  assert.equal(
    previewEvidence(db, "lead", withInterview("a", reviewed.id, 1)).sources[2]
      .speaker,
    "unidentified",
  );
  const body = { ...selected, confirm: true, token: preview.token };
  assert.throws(() => approvedEvidence(db, "lead", body, "session"), {
    status: 422,
  });
  body.interviewConsent = true;
  Object.assign(body, authorizeEvidence(db, "lead", body, "session"));
  assert.equal(
    approvedEvidence(db, "lead", body, "session").token,
    preview.token,
  );
  saveTranscript(db, "lead", {
    id: reviewed.id,
    version: reviewed.version,
    segments: reviewed.segments,
    reviewed: false,
  });
  assert.equal(available("a").length, 0);
  assert.throws(() => approvedEvidence(db, "lead", body, "session"), {
    status: 403,
  });
});

test("default English preserves evidence language and distinct IDs for people with the same name", (t) => {
  const { db, input } = workspace(t);
  db.prepare("UPDATE people SET name='ADA FICTION' WHERE id='b'").run();
  db.prepare(
    "UPDATE pool_profiles SET background='ADA FICTION 曾帶領前線團隊。' WHERE person='b'",
  ).run();
  const english = { ...input, language: undefined };
  const preview = previewEvidence(db, "lead", english, "session");
  assert.equal(preview.language, "en");
  assert.equal(preview.question, "How does Candidate handle demand?");
  assert.match(preview.sources[1].text, /Candidate handled replenishment/);
  assert.match(preview.sources[2].text, /Candidate 曾帶領前線團隊/);
  assert.deepEqual(
    preview.sources.slice(1).map((s) => s.link.params.person),
    ["a", "b"],
  );
  assert.doesNotMatch(
    JSON.stringify(preview.sources),
    /Ada Fiction|Candidate [AB]\b/i,
  );
  assert.match(previewEvidence(db, "lead", input).question, /候選人 handle/);
  assert.match(
    previewEvidence(db, "lead", { ...english, question: "" }).question,
    /Compare both candidates/,
  );
  assert.match(
    previewEvidence(db, "second", english).sources[1].text,
    /applied/,
  );
  assert.throws(
    () => previewEvidence(db, "lead", { ...english, language: "fr" }),
    { status: 422 },
  );
  assert.throws(
    () =>
      approvedEvidence(
        db,
        "lead",
        { ...input, confirm: true, token: preview.token },
        "session",
      ),
    { status: 409 },
  );
});

test("a follow-up keeps only the selected quote and the brief, and checks its source and session afresh", (t) => {
  const { db, input } = workspace(t);
  const preview = previewEvidence(db, "lead", input, "session");
  const { id, pin } = preview.sources[2];
  const focus = { id, pin, quote: "Managed returns" };
  const follow = {
    ...input,
    focus,
    question: "What part of returns did they own?",
  };
  const next = previewEvidence(db, "lead", follow, "session");
  assert.deepEqual(
    next.subjects.map((s) => s.id),
    ["B"],
  );
  assert.deepEqual(
    next.sources.map((s) => s.id),
    ["J1", "B1"],
  );
  assert.equal(next.sources[1].text, focus.quote);
  assert.equal(next.sources[1].pin, pin);
  assert.doesNotMatch(
    JSON.stringify(next),
    /replenishment|Ada Fiction|How does/,
  );
  assert.throws(
    () =>
      approvedEvidence(
        db,
        "lead",
        { ...follow, token: preview.token, confirm: true },
        "session",
      ),
    { status: 409 },
  );
  assert.throws(() => previewEvidence(db, "lead", follow, "other-session"), {
    status: 409,
  });
  assert.throws(
    () =>
      previewEvidence(
        db,
        "lead",
        { ...follow, focus: { ...focus, id: "A1" } },
        "session",
      ),
    { status: 409 },
  );
  assert.throws(
    () =>
      previewEvidence(
        db,
        "lead",
        { ...follow, focus: { ...focus, quote: "Invented quote" } },
        "session",
      ),
    { status: 422 },
  );
  const shortened = previewEvidence(
    db,
    "lead",
    { ...follow, focus: { ...focus, quote: "returns" } },
    "session",
  );
  assert.equal(shortened.sources[1].text, "returns");
  assert.notEqual(shortened.token, next.token);
  db.prepare(
    "UPDATE pool_profiles SET background='Managed returns in a different role' WHERE person='b'",
  ).run();
  assert.throws(() => previewEvidence(db, "lead", follow, "session"), {
    status: 409,
  });
});

test("an interview follow-up retains the cited revision, timestamp and separate consent requirement", (t) => {
  const { db, opening, input } = workspace(t);
  const record = recording(db, opening, "a");
  const selection = {
    ...input,
    people: [{ id: "a", interview: { id: record.id, part: 0 } }, { id: "b" }],
  };
  const initial = previewEvidence(db, "lead", selection, "session");
  const citation = initial.sources.find((s) => s.id === "A3");
  assert.deepEqual(citation.link.params, {
    id: record.id,
    t: 8.5,
    revision: record.version,
  });
  const request = {
    ...selection,
    focus: { id: citation.id, quote: "Matched supply", pin: citation.pin },
    question: "How?",
    confirm: true,
  };
  const follow = previewEvidence(db, "lead", request, "session");
  assert.deepEqual(
    follow.sources.map((s) => s.id),
    ["J1", "A3"],
  );
  assert.equal(follow.sources[1].link.params.revision, record.version);
  request.token = follow.token;
  assert.throws(() => approvedEvidence(db, "lead", request, "session"), {
    status: 422,
  });
  request.interviewConsent = true;
  Object.assign(request, authorizeEvidence(db, "lead", request, "session"));
  assert.equal(
    approvedEvidence(db, "lead", request, "session").token,
    follow.token,
  );
  saveTranscript(db, "lead", {
    id: record.id,
    version: record.version,
    // The text and the generic "候選人" label stay unchanged. Correcting the
    // attested role in a new review must still invalidate the previous citation.
    segments: record.segments.map((line, i) =>
      i === 1 ? { ...line, speakerRole: "unidentified" } : line,
    ),
    reviewed: true,
  });
  assert.throws(() => approvedEvidence(db, "lead", request, "session"), {
    status: 409,
  });
  const revised = previewEvidence(
    db,
    "lead",
    selection,
    "session",
  ).sources.find((s) => s.id === citation.id);
  assert.equal(revised.link.params.revision, record.version + 1);
  assert.equal(revised.speaker, "unidentified");
  assert.equal(revised.localOnly, true);
});

test("a provider or model switch invalidates the old approval before the inference boundary", (t) => {
  const { db, input } = workspace(t);
  const session = "isolated-session";
  const preview = previewEvidence(db, "lead", input, session);
  const initial = { ...input, token: preview.token, confirm: true };
  const approval = authorizeEvidence(db, "lead", initial, session);
  assert.notEqual(approval.approval, preview.token);
  let calls = 0;
  function dispatch(body) {
    const current = approvedEvidence(db, "lead", body, session);
    calls++;
    return current;
  }
  assert.throws(() => dispatch(initial), { status: 409 });
  for (const selection of [
    { provider: "openai", model: "gpt-6-luna" },
    { provider: "opencode-go", model: "kimi-k3" },
  ]) {
    const changed = { ...initial, ...approval, ...selection };
    const before = calls;
    assert.throws(() => dispatch(changed), { status: 409 });
    assert.equal(calls, before);
    const fresh = authorizeEvidence(db, "lead", changed, session);
    assert.notEqual(fresh.approval, approval.approval);
    assert.equal(dispatch({ ...changed, ...fresh }).token, preview.token);
  }
  assert.equal(calls, 2);
  assert.throws(
    () =>
      authorizeEvidence(db, "lead", { ...initial, confirm: false }, session),
    { status: 422 },
  );
  assert.throws(
    () =>
      authorizeEvidence(db, "lead", { ...initial, model: "unlisted" }, session),
    { status: 422 },
  );
});

test("local transcript lines cannot be selected for a provider follow-up", (t) => {
  const { db, opening, input } = workspace(t);
  const { id } = recording(db, opening, "a");
  for (const part of [0, 1]) {
    const body = { ...input, people: [{ id: "a", interview: { id, part } }] };
    const preview = previewEvidence(db, "lead", body, "session");
    const source = preview.sources.find((s) => s.localOnly);
    assert.equal(source.speaker, part ? "unidentified" : "interviewer");
    assert.throws(
      () =>
        previewEvidence(
          db,
          "lead",
          {
            ...body,
            focus: {
              id: source.id,
              pin: source.pin,
              quote: source.text.slice(0, 5),
            },
          },
          "session",
        ),
      { status: 422 },
    );
    if (part === 0) {
      const candidate = preview.sources.find((s) => s.speaker === "candidate");
      assert.equal(candidate.localOnly, false);
      assert.throws(
        () =>
          authorizeEvidence(
            db,
            "lead",
            { ...body, token: preview.token, confirm: true },
            "session",
          ),
        { status: 422 },
      );
    }
  }
});

test("a profile rename can neither grant nor revoke a reviewed speaker role", (t) => {
  const { db, opening, input } = workspace(t);
  const { id, version } = recording(db, opening, "a");
  const reviewed = saveTranscript(db, "lead", {
    id,
    version,
    reviewed: true,
    segments: [
      {
        start: 1,
        end: 2,
        speaker: "Ada Fiction",
        speakerRole: "candidate",
        text: "I planned orders.",
      },
      {
        start: 3,
        end: 4,
        speaker: "Future Alias",
        speakerRole: "unidentified",
        text: "Private aside.",
      },
      {
        start: 5,
        end: 6,
        speaker: "Interviewer Alias",
        speakerRole: "interviewer",
        text: "Describe your team.",
      },
    ],
  });
  const body = { ...input, people: [{ id: "a", interview: { id, part: 0 } }] };
  for (const name of [
    "Ada Fiction",
    "Future Alias",
    "Interviewer Alias",
    "Another Name",
  ]) {
    db.prepare("UPDATE people SET name=? WHERE id='a'").run(name);
    const preview = previewEvidence(db, "lead", body, "session");
    const lines = preview.sources.filter((s) => s.kind === "interview");
    assert.deepEqual(
      lines.map((s) => [s.id, s.speaker, s.localOnly, s.link.params.revision]),
      [
        ["A2", "candidate", false, reviewed.version],
        ["A3", "unidentified", true, reviewed.version],
        ["A4", "interviewer", true, reviewed.version],
      ],
    );
    for (const source of lines.slice(1)) {
      const focus = { id: source.id, pin: source.pin, quote: source.text };
      assert.throws(
        () => previewEvidence(db, "lead", { ...body, focus }, "session"),
        { status: 422 },
      );
    }
  }
});

test("legacy transcripts only treat explicit role labels as evidence, even after a rename", (t) => {
  const { db, opening, input } = workspace(t);
  const { id, version } = recording(db, opening, "a");
  const segments = [
    "Ada Fiction",
    "Future Alias",
    "Candidate",
    "候選人",
    "Interviewer",
    "面試官",
  ].map((speaker, i) => ({
    speaker,
    start: i,
    end: i + 1,
    text: "Statement " + i,
  }));
  // Simulate an approved revision written before speaker roles were stored.
  db.prepare(
    `INSERT INTO interview_transcripts
    (interview,version,author,savedAt,provider,reviewed,segments)
    VALUES(?,?,'lead',?,'legacy',1,?)`,
  ).run(id, version + 1, new Date().toISOString(), JSON.stringify(segments));
  const body = { ...input, people: [{ id: "a", interview: { id, part: 0 } }] };
  for (const name of ["Ada Fiction", "Future Alias", "Interviewer"]) {
    db.prepare("UPDATE people SET name=? WHERE id='a'").run(name);
    const preview = previewEvidence(db, "lead", body, "session");
    assert.deepEqual(
      preview.sources
        .filter((s) => s.kind === "interview")
        .map((s) => [s.speaker, s.localOnly]),
      [
        ["unidentified", true],
        ["unidentified", true],
        ["candidate", false],
        ["candidate", false],
        ["interviewer", true],
        ["interviewer", true],
      ],
    );
  }
});
