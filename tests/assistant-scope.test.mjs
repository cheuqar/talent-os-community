import test from "node:test";
import assert from "node:assert/strict";
import { singleEvidenceKind } from "../lib/assistant-free.mjs";
import { evidenceKinds } from "../lib/assistant-workflows.mjs";
import {
  previewEvidence,
  authorizeEvidence,
  approvedEvidence,
} from "../lib/assistant.mjs";
import { importInterview } from "../lib/interviews.mjs";
import { setup } from "./support.mjs";

test("source requests respect grammatical scope, negation and a compound list", () => {
  for (const [text, expected] of [
    ["Use only the profile to prepare an interview question.", "profile"],
    ["Do NOT use only the profile.", "all"],
    [
      "Use only the profile and the reviewed transcript to check the work.",
      "profile+interview",
    ],
    ["From the interview alone, what did the person do?", "interview"],
    ["Refer exclusively to the application record.", "application"],
    ["只按面試原話準備追問。", "interview"],
    ["只用履歷及逐字稿，比較內容。", "profile+interview"],
    ["請不要只用履歷。", "all"],
  ])
    assert.equal(singleEvidenceKind(text), expected, text);
});

test("a narrower source request discards a previously selected job section and binds approval to what remains", (t) => {
  const { db, add, submit } = setup();
  t.after(() => db.close());
  const opening = add("fixed", 1, {
    title: "Private role context",
    brief: "Opening approval note.\n".repeat(420),
  });
  db.prepare("INSERT INTO people VALUES('scoped-demo','Scope Example')").run();
  db.prepare("INSERT INTO pool_profiles VALUES(?,?,?,?)").run(
    "scoped-demo",
    "lead",
    "Intake clerk",
    "Checked signed pick lists.",
  );
  submit("application", opening, { person: "scoped-demo" });
  const bytes = Buffer.alloc(64);
  bytes.write("RIFF");
  bytes.write("WAVE", 8);
  const recording = importInterview(db, "lead", {
    opening,
    person: "scoped-demo",
    bytes,
    consent: true,
    reviewed: true,
    title: "Delivery review",
    segments: [
      { start: 0, end: 1, speaker: "面試官", text: "The host gave a number." },
      { start: 1, end: 2, speaker: "候選人", text: "I checked one delivery." },
    ],
  });
  const query = {
    opening,
    people: [{ id: "scoped-demo", interview: { id: recording.id, part: 0 } }],
    sections: { J1: 1 },
    language: "en",
    question: "Use only the profile to prepare an interview question.",
  };
  const p = previewEvidence(db, "lead", query, "session");
  assert.deepEqual(
    p.sources.map((s) => s.kind),
    ["profile"],
  );
  assert.equal(p.evidenceKind, "profile");
  const stated = {
    ...query,
    evidenceKind: "profile",
    token: p.token,
    confirm: true,
    provider: "openai",
    model: "gpt-5.4-mini",
  };
  const approved = {
    ...stated,
    ...authorizeEvidence(db, "lead", stated, "session"),
  };
  assert.ok(approvedEvidence(db, "lead", approved, "session"));
  assert.throws(
    () =>
      approvedEvidence(
        db,
        "lead",
        {
          ...approved,
          question: "Use only the transcript.",
          evidenceKind: "interview",
        },
        "session",
      ),
    { status: 409 },
  );
  assert.throws(
    () =>
      previewEvidence(db, "lead", { ...query, evidenceKind: "application" }),
    { status: 422 },
  );
  const combined = previewEvidence(db, "lead", {
    ...query,
    question: "Use only the profile and the interview.",
  });
  assert.deepEqual(
    combined.sources.map((s) => s.kind),
    ["profile", "interview"],
  );
  assert.doesNotMatch(
    JSON.stringify(combined.sources),
    /Opening approval|The host gave/,
  );
  const apps = previewEvidence(db, "lead", {
    ...query,
    question: "",
    evidenceKind: "profile+application",
  });
  assert.deepEqual(
    apps.sources.map((s) => s.id),
    ["A1", "A0"],
  );
  const event = previewEvidence(db, "lead", {
    ...query,
    question: "",
    evidenceKind: "application",
  });
  assert.equal(event.sources.length, 1);
  assert.equal(event.sources[0].kind, "application");
  assert.doesNotMatch(event.sources[0].text, /pick lists|delivery/);
});

test("the default question follows an application-only evidence choice in both languages", (t) => {
  const { db, add, submit } = setup();
  t.after(() => db.close());
  const opening = add();
  for (const id of ["first", "second-applicant"]) {
    db.prepare("INSERT INTO people VALUES(?,?)").run(id, id);
    db.prepare("INSERT INTO pool_profiles VALUES(?,?,?,?)").run(
      id,
      "lead",
      "",
      "",
    );
    submit("application", opening, { person: id });
  }
  for (const [language, people, expected] of [
    ["en", [{ id: "first" }], /What does this application record confirm/],
    ["zh-HK", [{ id: "first" }], /這項申請紀錄/],
    [
      "en",
      [{ id: "first" }, { id: "second-applicant" }],
      /What does each application confirm/,
    ],
    ["zh-HK", [{ id: "first" }, { id: "second-applicant" }], /兩項申請紀錄/],
  ]) {
    const body = {
      opening,
      people,
      language,
      workflow: "free",
      evidenceKind: "application",
      question: "",
    };
    const preview = previewEvidence(db, "lead", body);
    assert.match(preview.question, expected);
    assert.ok(preview.sources.every((s) => s.kind === "application"));
    const own = "What could we ask about the work?";
    assert.equal(
      previewEvidence(db, "lead", { ...body, question: own }).question,
      own,
    );
  }
});

test("blank questions refer to the brief only when it is shared", (t) => {
  const { db, add, submit } = setup();
  t.after(() => db.close());
  const opening = add();
  const applicants = ["north", "south"].map((id, index) => {
    db.prepare("INSERT INTO people VALUES(?,?)").run(id, id);
    db.prepare("INSERT INTO pool_profiles VALUES(?,?,?,?)").run(
      id,
      "lead",
      "",
      "Checked delivery receipts.",
    );
    submit("application", opening, { person: id });
    const bytes = Buffer.alloc(64);
    bytes.write("RIFF");
    bytes.write("WAVE", 8);
    bytes.writeUInt8(index, 24);
    const recording = importInterview(db, "lead", {
      opening,
      person: id,
      bytes,
      consent: true,
      reviewed: true,
      title: "Handover",
      segments: [
        { start: 0, end: 1, speaker: "候選人", text: "I checked receipts." },
      ],
    });
    return { id, interview: { id: recording.id, part: 0 } };
  });
  for (const language of ["en", "zh-HK"]) {
    for (const count of [1, 2]) {
      for (const evidenceKind of Object.keys(evidenceKinds)) {
        const { sources, question } = previewEvidence(db, "lead", {
          opening,
          people: applicants.slice(0, count),
          language,
          evidenceKind,
          question: "",
        });
        const kinds = new Set(
          sources.filter((s) => !s.localOnly).map((s) => s.kind),
        );
        const brief = /\b(?:brief|requirements)\b|職位要求/i;
        if (evidenceKind === "all") {
          assert.ok(kinds.has("opening"));
          assert.match(question, brief);
        } else {
          assert.deepEqual(kinds, new Set(evidenceKind.split("+")));
          assert.doesNotMatch(question, brief);
          if (evidenceKind === "application") continue;
          assert.match(
            question,
            language === "en" ? /selected records/ : /所選資料/,
          );
          assert.equal(/each applicant|每人/i.test(question), count === 2);
        }
      }
    }
  }
});
