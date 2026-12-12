import assert from "node:assert/strict";
import test from "node:test";
import {
  previewEvidence,
  approvedEvidence,
  authorizeEvidence,
} from "../lib/assistant.mjs";
import {
  intakeModelInput,
  operationalRows,
} from "../lib/assistant-operations.mjs";
import { grant } from "../lib/scope.mjs";
import { setup } from "./support.mjs";

function workspace(t) {
  const tools = setup();
  t.after(() => tools.db.close());
  return tools;
}
const intake = (opening, extra = {}) => ({
  workflow: "client-intake",
  language: "en",
  opening,
  people: [],
  ...extra,
});
const followup = (opening, taskId, extra = {}) => ({
  ...intake(opening),
  workflow: "placement-check-in",
  taskId,
  ...extra,
});
function approve(db, body) {
  const { token } = previewEvidence(db, "lead", body, "session");
  const request = {
    ...body,
    token,
    confirm: true,
    provider: "openai",
    model: "gpt-5.4-mini",
  };
  return { ...request, ...authorizeEvidence(db, "lead", request, "session") };
}

test("intake uses current capacity, pause status, revised action and agency due date with local citations", (t) => {
  const { db, add, submit, place, state } = workspace(t);
  const opening = add("fixed", 4, {
    title: "Fulfilment planner",
    brief: "Superseded brief",
  });
  place(opening);
  const seat = Object.values(state(opening).seats).find(
    (s) => s.state === "available",
  );
  submit("seat", opening, {
    action: "hold",
    seat: seat.id,
    reason: "Private approval",
  });
  submit("status", opening, { status: "paused", reason: "Private reason" });
  submit("revise", opening, {
    brief: "Coordinate depot handovers.",
    nextAction: "Request depot roster; call +852 2345 6789.",
    deadline: "2026-11-20",
    reason: "Private negotiation",
  });
  const query = intake(opening),
    { sources } = previewEvidence(db, "lead", query);
  assert.deepEqual(
    sources.map((s) => [s.id, s.kind]),
    [
      ["J1", "opening"],
      ["J2", "mandate"],
      ["J3", "mandate"],
    ],
  );
  assert.equal(sources[0].text, "Coordinate depot handovers.");
  assert.match(
    sources[1].text,
    /paused.*fixed target is 4 seats.*Available 2, on hold 1, awaiting start 1, started 0/i,
  );
  assert.match(sources[1].conversationCue, /before we resume sourcing/);
  assert.match(
    sources[2].text,
    /Request depot roster.*team action is due on 2026-11-20/is,
  );
  assert.doesNotMatch(
    JSON.stringify(sources),
    /Superseded|Private |2345|6789|Fictional Person/,
  );
  const request = approve(db, query);
  submit("task", opening, { task: Object.keys(state(opening).tasks)[0] });
  assert.ok(approvedEvidence(db, "lead", request, "session"));
  submit("revise", opening, {
    brief: "Coordinate depot handovers.",
    nextAction: "Schedule revised handover.",
    reason: "Mandate changed",
  });
  assert.throws(() => approvedEvidence(db, "lead", request, "session"), {
    status: 409,
  });
});

test("intake distinguishes an undecided headcount from ongoing recruitment and records absent actions", (t) => {
  const { db, add } = workspace(t);
  for (const [mode, expected] of [
    ["unknown", /Headcount is undecided/],
    ["rolling", /ongoing with no fixed target/],
  ]) {
    const opening = add(mode);
    const p = previewEvidence(db, "lead", intake(opening));
    assert.match(p.sources[1].text, expected);
    assert.doesNotMatch(p.sources[1].text, /target is 0/);
    assert.match(
      p.sources[2].text,
      /not recorded a next action.*not set a date/s,
    );
    assert.equal(p.sources[1].link.params.tab, "capacity");
  }
});

test("a follow-up uses only its own contact party, due date and placement history", (t) => {
  const { db, add, submit, place, state, setTime } = workspace(t);
  const opening = add("fixed", 2, {
    title: "Secret role title",
    brief: "Hidden dossier",
    nextAction: "Private step",
  });
  const placement = place(opening);
  const [candidate, client] = Object.values(state(opening).tasks);
  const q = followup(opening, client.id);
  const preview = () => previewEvidence(db, "lead", q);
  assert.deepEqual(
    preview().sources.map((s) => s.kind),
    ["check-in", "check-in"],
  );
  assert.match(
    preview().sources[1].text,
    /planned start is 2026-12-01.*yet to be confirmed/,
  );
  assert.match(preview().sources[1].conversationCue, /Has the person started/);
  const other = previewEvidence(
    db,
    "lead",
    followup(opening, candidate.id, { language: "zh-HK" }),
  );
  assert.match(other.sources[0].text, /候選人/);
  assert.match(other.sources[1].conversationCue, /您已經到職了嗎/);
  const selected = JSON.stringify(preview().sources.map((s) => s.text));
  assert.doesNotMatch(selected, /Secret|Hidden|Private|Fictional|task_|op_/);
  let request = approve(db, q);
  submit("task", opening, { task: client.id, date: "2026-12-14" });
  assert.throws(() => approvedEvidence(db, "lead", request, "session"), {
    status: 409,
  });
  request = approve(db, q);
  setTime("2026-12-04T01:00:00Z");
  submit("confirm", opening, { placement });
  assert.throws(() => approvedEvidence(db, "lead", request, "session"), {
    status: 409,
  });
  assert.match(preview().sources[0].text, /2026-12-14/);
  assert.match(
    preview().sources[1].text,
    /confirmed start was 2026-12-04.*planned start was 2026-12-01/,
  );
  setTime("2026-12-10T01:00:00Z");
  submit("depart", opening, { placement, reason: "Private departure reason" });
  assert.match(
    preview().sources[1].text,
    /started on 2026-12-04 and ended on 2026-12-10/,
  );
  assert.doesNotMatch(JSON.stringify(preview().sources), /Private departure/);
  submit("task", opening, { task: client.id });
  assert.throws(preview, { status: 409 });
  assert.ok(previewEvidence(db, "lead", followup(opening, candidate.id)));
});

test("same client, other task, restricted opening and read-only permissions keep their boundaries", (t) => {
  const { db, add, place, state, submit } = workspace(t);
  const opening = add("fixed", 1, { restricted: true, grantCreator: true });
  const sibling = add(),
    p = place(opening);
  place(sibling);
  const own = Object.values(state(opening).tasks)[0].id,
    other = Object.keys(state(sibling).tasks)[0];
  for (const target of [other, "constructor", "__proto__"])
    assert.throws(
      () => previewEvidence(db, "lead", followup(opening, target)),
      { status: 404 },
    );
  assert.throws(() => previewEvidence(db, "lead", followup(opening, "")), {
    status: 422,
  });
  assert.throws(
    () =>
      previewEvidence(
        db,
        "lead",
        followup(opening, own, { people: [{ id: "anything" }] }),
      ),
    { status: 422 },
  );
  assert.throws(() => previewEvidence(db, "second", followup(opening, own)), {
    status: 403,
  });
  grant(db, "second", "opening", opening, "read");
  const body = followup(opening, own),
    r = previewEvidence(db, "second", body, "read");
  assert.equal(r.canSend, false);
  assert.throws(
    () =>
      authorizeEvidence(
        db,
        "second",
        { ...body, token: r.token, confirm: true },
        "read",
      ),
    { status: 403 },
  );
  submit("fail", opening, { placement: p, reason: "Unshared detail" });
  const source = previewEvidence(db, "lead", body).sources[1];
  assert.match(source.text, /non-start was recorded/);
  assert.doesNotMatch(source.text, /Unshared/);
});

test("operational guides require complete source coverage and preserve the recorded facts", () => {
  const preview = {
    language: "en",
    sources: [
      {
        id: "J1",
        kind: "check-in",
        text: "The follow-up is due on 2026-11-14.",
        conversationCue: "How should we follow up?",
      },
    ],
  };
  const row = {
    subject: "J",
    source: "J1",
    quote: "due on 2026-11-14",
    answer: "The appointment happened yesterday.",
    question: "What would you like us to prepare?",
  };
  assert.deepEqual(operationalRows({ rows: [row] }, preview)?.rows, [
    {
      ...row,
      quote: preview.sources[0].text,
      answer: preview.sources[0].conversationCue,
    },
  ]);
  for (const rows of [
    [],
    [row, row],
    [{ ...row, subject: "A" }],
    [{ ...row, quote: "tomorrow" }],
    [{ ...row, question: "What happened to the 32 people?" }],
    [{ ...row, source: "J2" }],
  ])
    assert.equal(operationalRows({ rows }, preview), null);
});

test("a client question preserves complete amounts, dates and technology versions from its selected passage", () => {
  const source = {
    id: "J1",
    kind: "opening",
    text: "Maintain .NET 8.0. Review a 12.5% tolerance by 2027-09-19. Compare with 百分之十二點五。",
  };
  const preview = {
    workflow: "client-intake",
    language: "en",
    sources: [source],
  };
  const result = (part, question) =>
    operationalRows(
      { rows: [{ subject: "J", source: "J1", part, question }] },
      preview,
    );
  assert.equal(
    intakeModelInput(preview).sources[0].text,
    "[1] Maintain .NET 8.0.\n[2] Review a 12.5% tolerance by 2027-09-19.\n[3] Compare with 百分之十二點五。",
  );
  assert.equal(
    result("[2]", "Who owns the 12.5 percent tolerance?").rows[0].quote,
    "Review a 12.5% tolerance by 2027-09-19.",
  );
  assert.ok(result(3, "物料的百分之十二點五容差由誰批核？"));
  assert.ok(result(3, "Who owns the 12.5% tolerance?"));
  for (const [part, question] of [
    [2, "Why allow 5%?"],
    [2, "Why allow 12?"],
    [2, "Why allow 19 days?"],
    [3, "是否容許百分之五？"],
    [2.5, "Who approves?"],
    ["[999]", "Who approves?"],
  ]) {
    assert.equal(result(part, question), null);
  }
});

test("a placement can use only probes offered for its actual status and contact", () => {
  const source = {
    id: "J2",
    kind: "check-in",
    text: "The planned start is unconfirmed.",
    conversationCue: "Has the person started?",
    questionOptions: ["contact-time"],
  };
  const preview = {
    workflow: "placement-check-in",
    language: "en",
    sources: [source],
  };
  const result = (probe) =>
    operationalRows(
      { rows: [{ subject: "J", source: "J2", part: 1, probe }] },
      preview,
    );
  assert.match(
    result("contact-time").rows[0].question,
    /contact|time|reach|follow up/i,
  );
  for (const probe of [undefined, "settling-in", "future-contact", "__proto__"])
    assert.equal(result(probe), null);
});

test("indexed long client sentences preserve quantities on the 350-character boundary", () => {
  const passage = "項".repeat(347) + "98.5%為要求。";
  const sent = intakeModelInput({ sources: [{ id: "J1", text: passage }] })
    .sources[0].text;
  assert.ok(sent.includes("[2] 98.5%為要求。"));
});

test("a single vacancy uses singular wording and the follow-up adds a first-month outcome", (t) => {
  const { db, add } = workspace(t);
  const preview = previewEvidence(db, "lead", intake(add("fixed", 1)));
  const mandate = preview.sources.find((s) => s.id === "J2");
  assert.match(mandate.text, /1 seat\./u);
  const result = operationalRows(
    {
      rows: [
        { subject: "J", source: "J2", probe: "first-deliverable", part: 1 },
      ],
    },
    { language: "en", sources: [mandate] },
  ).rows[0];
  assert.match(result.question, /first month/u);
  assert.notEqual(result.question, result.answer);
});

test("a version comparison can cite two adjoining sentences only when the complete span is unambiguous", () => {
  const current = "Operate the .NET 8.0 services.",
    retired = "The old 6.0 deployment was retired.";
  const question =
    "For the migration from 6.0 to 8.0, which checks are still open?";
  const run = (text, part, q = question) =>
    operationalRows(
      { rows: [{ subject: "J", source: "J1", part, question: q }] },
      {
        workflow: "client-intake",
        language: "en",
        sources: [{ id: "J1", kind: "opening", text }],
      },
    );
  const adjacent = current + "  " + retired;
  const reversed = run(
    adjacent,
    1,
    "Why did we migrate from 8.0 to the current 6.0 version?",
  ).rows[0];
  assert.match(reversed.question, /if any, remains open/);
  assert.doesNotMatch(reversed.question, /current 6.0/);
  assert.equal(run("Support desk\n" + adjacent, 2).rows[0].quote, adjacent);
  assert.equal(run(adjacent, 2).rows[0].quote, adjacent);
  for (const [text, part, q] of [
    [current + "\n" + retired, 1, question],
    [retired + " " + current + " An archive also uses 6.0.", 2, question],
    [current + " " + retired, 1, "Who should operate 6.0?"],
    [current + " " + retired, 1, "What changed from 8.0 to 6.5?"],
    [current + " Verify the controls. " + retired, 1, question],
  ])
    assert.equal(run(text, part, q), null);
});

test("a title-only client intake opens with the client’s scope to define", (t) => {
  const { db, add } = workspace(t);
  const preview = previewEvidence(
    db,
    "lead",
    intake(add("fixed", 1, { title: "Duty coordinator", brief: "" })),
  );
  const source = preview.sources[0];
  assert.equal(source.titleOnly, true);
  const result = operationalRows(
    {
      rows: [
        {
          subject: "J",
          source: "J1",
          part: 1,
          question: "When did your container service start?",
        },
      ],
    },
    { ...preview, workflow: "client-intake", sources: [source] },
  ).rows[0];
  assert.match(result.answer, /Only the job title/);
  assert.match(result.question, /deliver first/);
  assert.equal(result.quote, "Duty coordinator");
});

test("a role duty uses a neutral job noun while verb-form hiring decisions remain subject to the policy", () => {
  const source = {
    id: "J1",
    kind: "opening",
    text: "Reconcile late balances from three kiosks.",
  };
  const run = (question) =>
    operationalRows(
      { rows: [{ subject: "J", source: "J1", part: 1, question }] },
      { workflow: "client-intake", language: "en", sources: [source] },
    ).rows[0].question;
  assert.equal(
    run("Will the hire reconcile every kiosk?"),
    "Will the person in this role reconcile every kiosk?",
  );
  assert.equal(
    run("Should we hire the applicant?"),
    "Should we hire the applicant?",
  );
  assert.equal(run("Should the hire be A or B?"), "Should the hire be A or B?");
});
