import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setup } from "./support.mjs";
import { grant } from "../lib/scope.mjs";
import { hash } from "../lib/store.mjs";
import { asrStatus, transcribeAudio } from "../lib/interviews-asr.mjs";
import {
  groupVoices,
  nameVoice,
  splitTurn,
} from "../lib/interviews-speakers.mjs";
import {
  audioForTranscription,
  checkPlaybackAccess,
  checkTranscriptionAccess,
  importInterview,
  interview,
  interviewAudio,
  interviews,
  reviewedInterviews,
  restoreInterview,
  saveTranscript,
  withdrawInterview,
  withdrawnInterviews,
} from "../lib/interviews.mjs";

const cue = {
  start: 0.12,
  end: 1.5,
  speaker: "Recruiter",
  speakerRole: "interviewer",
  text: "What did you change?",
};

function example(t) {
  const { db, submit, add } = setup();
  t.after(() => db.close());
  const opening = add("fixed", 2, { restricted: true, grantCreator: true });
  submit("application", opening, { name: "Jamie Example" });
  const person = db
    .prepare("SELECT person FROM applications WHERE opening=?")
    .get(opening).person;
  const bytes = Buffer.alloc(72);
  bytes.write("RIFF");
  bytes.write("WAVE", 8);
  const input = { opening, person, bytes, consent: true, title: "Screening" };
  return { db, opening, person, input, add, submit };
}

test("audio requires consent, management and a matching application, with deduplication per application", (t) => {
  const { db, input } = example(t);
  const version = db.pragma("user_version", { simple: true });
  assert.deepEqual(interviews(db, "lead").rows, []);
  assert.throws(() => importInterview(db, "second", input), { status: 403 });
  assert.throws(
    () => importInterview(db, "lead", { ...input, consent: false }),
    { status: 422 },
  );
  assert.throws(
    () => importInterview(db, "lead", { ...input, person: "other" }),
    { status: 422 },
  );
  assert.throws(
    () => importInterview(db, "lead", { ...input, bytes: Buffer.alloc(300) }),
    { status: 415 },
  );
  const first = importInterview(db, "lead", input);
  assert.equal(first.version, 0);
  assert.equal(first.recordedAt, null);
  assert.ok(first.consentAt);
  assert.equal(first.mime, "audio/wav");
  assert.equal(
    importInterview(db, "lead", { ...input, title: "Again" }).id,
    first.id,
  );
  assert.equal(interviews(db, "lead").rows.length, 1);
  assert.equal(db.pragma("user_version", { simple: true }), version);
  assert.equal("bytes" in first, false);
});

test("the recorder distinguishes duplicate names only inside the same opening", (t) => {
  const { db, opening, person } = example(t);
  assert.equal(interviews(db, "lead").openings[0].people[0].localRef, null);
  db.prepare("INSERT INTO people VALUES(?,?)").run(
    "person-12345678",
    "Jamie Example",
  );
  db.prepare("INSERT INTO applications VALUES(?,?,?)").run(
    "extra",
    opening,
    "person-12345678",
  );
  const people = interviews(db, "lead").openings[0].people;
  assert.deepEqual(
    people.map((p) => p.localRef).sort(),
    [person.slice(-8), "12345678"].sort(),
  );
  assert.equal(
    interviews(db, "lead", { person }).openings[0].people[0].localRef,
    person.slice(-8),
  );
});

test("the same opening grant protects lists, transcript revisions, playback and ASR", (t) => {
  const { db, opening, input } = example(t);
  const row = importInterview(db, "lead", {
    ...input,
    segments: [cue],
    reviewed: true,
  });
  assert.equal(interviews(db, "second").rows.length, 0);
  assert.equal(reviewedInterviews(db, "second").length, 0);
  assert.throws(() => interview(db, "second", row.id), { status: 403 });
  assert.throws(() => interviewAudio(db, "second", row.id, "bytes=0-1"), {
    status: 403,
  });
  grant(db, "second", "opening", opening, "read");
  assert.equal(interview(db, "second", row.id).canWrite, false);
  assert.deepEqual(interviewAudio(db, "second", row.id).bytes, input.bytes);
  assert.throws(() => saveTranscript(db, "second", row), { status: 403 });
  assert.throws(() => audioForTranscription(db, "second", row.id, 1), {
    status: 403,
  });
  grant(db, "second", "opening", opening, "manage");
  assert.deepEqual(
    audioForTranscription(db, "second", row.id, 1).bytes,
    input.bytes,
  );
  grant(db, "second", "opening", opening, null);
  assert.throws(() => saveTranscript(db, "second", row, "Test engine"), {
    status: 403,
  });
  assert.throws(() => interview(db, "second", row.id, 1), { status: 403 });
});

test("byte range responses allow bounded, open-ended and suffix playback", (t) => {
  const { db, input } = example(t);
  const { id } = importInterview(db, "lead", input);
  const audio = (range) => interviewAudio(db, "lead", id, range);
  assert.equal(audio().status, 200);
  assert.equal(audio("bytes=0-3").status, 206);
  assert.equal(audio("bytes=0-3").bytes.toString(), "RIFF");
  assert.equal(audio("bytes=65-").bytes.length, 7);
  assert.equal(audio("bytes=-9").start, 63);
  assert.equal(audio("bytes=0-9000").end, 71);
  for (const bad of [
    "bytes=72-",
    "bytes=8-1",
    "bytes=-",
    "bytes=2-5,7-9",
    "bytes=-0",
  ])
    assert.equal(audio(bad).status, 416);
});

test("review is an explicit revision and stale or malformed edits never replace it", (t) => {
  const { db, input, opening, person } = example(t);
  const uploaded = importInterview(db, "lead", input);
  const request = {
    id: uploaded.id,
    version: 0,
    segments: [{ ...cue, rawText: "Original recognition" }],
  };
  const draft = saveTranscript(db, "lead", request, "Offline ASR");
  assert.equal(draft.segments[0].rawText, "Original recognition");
  assert.deepEqual(reviewedInterviews(db, "lead"), []);
  const review = {
    id: draft.id,
    version: draft.version,
    reviewed: true,
    segments: [cue],
  };
  for (const patch of [
    { speaker: "  " },
    { start: -1 },
    { end: 0.11 },
    { text: "" },
  ])
    assert.throws(
      () =>
        saveTranscript(db, "lead", {
          ...review,
          segments: [{ ...cue, ...patch }],
        }),
      { status: 422 },
    );
  const accepted = saveTranscript(db, "lead", review);
  assert.equal(accepted.version, 2);
  assert.equal(accepted.reviewer, "Lead");
  assert.deepEqual(
    reviewedInterviews(db, "lead", { opening, person })[0].segments,
    [cue],
  );
  assert.deepEqual(
    reviewedInterviews(db, "lead", { opening, person: "other" }),
    [],
  );
  assert.throws(() => saveTranscript(db, "lead", review), { status: 409 });
  assert.throws(() => audioForTranscription(db, "lead", draft.id, 1), {
    status: 409,
  });
  saveTranscript(db, "lead", { ...request, version: 2 }, "Second recognition");
  assert.deepEqual(reviewedInterviews(db, "lead"), []);
  const old = interview(db, "lead", draft.id, 2);
  assert.equal(old.selected, 2);
  assert.equal(old.versions[1].reviewed, 1);
  assert.equal(old.segments[0].text, cue.text);
});

test("missing local models leave the saved recording available to retry", async (t) => {
  const { db, input } = example(t);
  const old = process.env.TALENT_ASR_HOME;
  t.after(() => {
    if (old === undefined) delete process.env.TALENT_ASR_HOME;
    else process.env.TALENT_ASR_HOME = old;
  });
  process.env.TALENT_ASR_HOME = "missing-test-model-directory";
  const row = importInterview(db, "lead", input);
  assert.equal(asrStatus().ready, false);
  await assert.rejects(
    transcribeAudio(audioForTranscription(db, "lead", row.id, 0)),
    { status: 503 },
  );
  assert.equal(interview(db, "lead", row.id).version, 0);
  assert.deepEqual(interviewAudio(db, "lead", row.id).bytes, input.bytes);
});

test("withdrawal seals prior versions, audio, ASR and assistant evidence and requires fresh consent to restore", (t) => {
  const { db, input, opening, person } = example(t);
  const row = importInterview(db, "lead", {
    ...input,
    segments: [cue],
    reviewed: true,
  });
  const { id, version } = row;
  const withdrawal = {
    id,
    version,
    reason: "Participant withdrew consent",
    confirm: true,
  };
  grant(db, "second", "opening", opening, "read");
  assert.equal(reviewedInterviews(db, "second").length, 1);
  assert.throws(() => withdrawInterview(db, "second", withdrawal), {
    status: 403,
  });
  for (const patch of [
    { reason: "  " },
    { confirm: false },
    { confirm: "true" },
  ]) {
    assert.throws(
      () => withdrawInterview(db, "lead", { ...withdrawal, ...patch }),
      { status: 422 },
    );
  }
  assert.throws(
    () => withdrawInterview(db, "lead", { ...withdrawal, version: 0 }),
    { status: 409 },
  );
  checkTranscriptionAccess(db, "lead", id, version);
  const { receipt } = withdrawInterview(db, "lead", withdrawal);
  for (const actor of ["lead", "second"]) {
    assert.deepEqual(interviews(db, actor).rows, []);
    assert.deepEqual(
      reviewedInterviews(db, actor, { opening, person, id }),
      [],
    );
    assert.throws(() => interview(db, actor, id, 1), { status: 404 });
    assert.throws(() => interviewAudio(db, actor, id, "bytes=0-1"), {
      status: 404,
    });
    assert.throws(() => checkPlaybackAccess(db, actor, id), { status: 404 });
  }
  assert.throws(() => audioForTranscription(db, "lead", id, version), {
    status: 404,
  });
  assert.throws(() => checkTranscriptionAccess(db, "lead", id, version), {
    status: 404,
  });
  assert.throws(() => saveTranscript(db, "lead", row, "In-flight ASR"), {
    status: 404,
  });
  assert.throws(() => importInterview(db, "lead", input), { status: 409 });
  const pending = withdrawnInterviews(db, "lead").withdrawn;
  assert.equal(pending.length, 1);
  assert.equal(pending[0].reason, withdrawal.reason);
  for (const key of ["title", "segments", "bytes", "interview"])
    assert.equal(key in pending[0], false);
  assert.deepEqual(withdrawnInterviews(db, "second").withdrawn, []);
  const restore = { id: receipt, opening, person, consent: true };
  assert.throws(
    () => restoreInterview(db, "lead", { ...restore, consent: false }),
    { status: 422 },
  );
  assert.throws(() => restoreInterview(db, "second", restore), { status: 403 });
  const draft = restoreInterview(db, "lead", restore);
  assert.equal(draft.id, id);
  assert.equal(draft.uploadedAt, row.uploadedAt);
  assert.equal(draft.version, 2);
  assert.equal(draft.reviewedAt, null);
  assert.deepEqual(draft.segments, [cue]);
  assert.deepEqual(interviewAudio(db, "second", id).bytes, input.bytes);
  assert.deepEqual(reviewedInterviews(db, "second"), []);
  assert.deepEqual(withdrawnInterviews(db, "lead").withdrawn, []);
  assert.throws(() => saveTranscript(db, "lead", row, "Late ASR"), {
    status: 409,
  });
  assert.throws(() => withdrawInterview(db, "lead", withdrawal), {
    status: 409,
  });
  withdrawInterview(db, "lead", { ...withdrawal, version: 2 });
  assert.throws(() => restoreInterview(db, "lead", restore), { status: 404 });
  const events = db
    .prepare(
      "SELECT * FROM interview_withdrawals WHERE interview=? ORDER BY version",
    )
    .all(id);
  assert.equal(events.length, 2);
  assert.equal(events[0].restoredAs, id);
  assert.equal(events[0].restoredBy, "lead");
  assert.equal(events[0].withdrawnBy, "lead");
  assert.equal(events[0].consentAt, row.consentAt);
  assert.equal(events[1].restoredAs, null);
});

test("correcting an association rechecks both grants and transfers no title, notes or approval", (t) => {
  const { db, input, opening, add, submit } = example(t);
  const target = add("fixed", 2, { restricted: true, grantCreator: true });
  submit("application", target, { name: "Morgan Example" });
  const person = db
    .prepare("SELECT person FROM applications WHERE opening=?")
    .get(target).person;
  const source = importInterview(db, "lead", {
    ...input,
    segments: [cue],
    reviewed: true,
    recordedAt: "2026-01-05T01:23:00Z",
  });
  grant(db, "second", "opening", opening, "manage");
  grant(db, "second", "opening", target, "manage");
  const { receipt } = withdrawInterview(db, "second", {
    ...source,
    reason: "Filed against another applicant",
    confirm: true,
  });
  const change = { id: receipt, opening: target, person, consent: true };
  assert.equal(withdrawnInterviews(db, "second").withdrawn.length, 1);
  for (const scope of [opening, target]) {
    grant(db, "second", "opening", scope, "read");
    assert.throws(() => restoreInterview(db, "second", change), {
      status: 403,
    });
    grant(db, "second", "opening", scope, "manage");
  }
  assert.throws(
    () => restoreInterview(db, "second", { ...change, person: input.person }),
    { status: 422 },
  );
  assert.throws(
    () => restoreInterview(db, "second", { ...change, consent: "true" }),
    { status: 422 },
  );
  const result = restoreInterview(db, "second", change);
  assert.notEqual(result.id, source.id);
  assert.equal(result.title, "");
  assert.equal(result.recordedAt, source.recordedAt);
  assert.equal(result.opening, target);
  assert.equal(result.person, person);
  assert.deepEqual(result.segments, []);
  assert.deepEqual(result.versions, []);
  assert.deepEqual(interviewAudio(db, "second", result.id).bytes, input.bytes);
  assert.deepEqual(reviewedInterviews(db, "lead"), []);
  assert.deepEqual(interviews(db, "lead", { opening }).rows, []);
  assert.throws(() => interview(db, "lead", source.id), { status: 404 });
  const replay = restoreInterview(db, "second", change);
  assert.equal(replay.id, result.id);
  assert.equal(replay.duplicate, true);
  grant(db, "second", "opening", target, null);
  assert.throws(() => interview(db, "second", result.id), { status: 403 });
  assert.equal(
    db
      .prepare("SELECT restoredAs FROM interview_withdrawals WHERE id=?")
      .get(receipt).restoredAs,
    result.id,
  );
});

test("a reviewed speaker role is immutable across name changes, including legacy transcripts", (t) => {
  const { db, input, person } = example(t);
  const { id } = importInterview(db, "lead", input);
  const turns = [
    { speaker: "Jamie Example" },
    { speaker: "Taylor Example" },
    { speaker: "Recruiter" },
    { speaker: "Jamie Example", speakerRole: "interviewer" },
    { speaker: "Speaker 2", speakerRole: "candidate" },
    { speaker: "Candidate", speakerRole: "unidentified" },
  ].map((s, i) => ({ start: i, end: i + 1, text: "Answer " + i, ...s }));
  const review = { id, version: 0, reviewed: true, segments: turns };
  assert.throws(
    () =>
      saveTranscript(db, "lead", {
        ...review,
        segments: [{ ...turns[0], speakerRole: "admin" }],
      }),
    { status: 422 },
  );
  const approved = saveTranscript(db, "lead", review);
  const expected = [
    "candidate",
    "unidentified",
    "interviewer",
    "interviewer",
    "candidate",
    "unidentified",
  ];
  const roles = (row) => row.segments.map((s) => s.speakerRole);
  assert.deepEqual(roles(approved), expected);
  const saved = db
    .prepare(
      "SELECT segments FROM interview_transcripts WHERE interview=? AND version=1",
    )
    .get(id);
  assert.deepEqual(roles({ segments: JSON.parse(saved.segments) }), expected);
  db.prepare("UPDATE people SET name=? WHERE id=?").run(
    "Taylor Example",
    person,
  );
  assert.deepEqual(roles(reviewedInterviews(db, "lead", { id })[0]), expected);
  const newer = saveTranscript(db, "lead", {
    ...review,
    version: 1,
    segments: [{ ...turns[0], speakerRole: "unidentified" }],
  });
  assert.deepEqual(roles(newer), ["unidentified"]);
  assert.deepEqual(roles(interview(db, "lead", id, 1)), expected);
  // A workspace created before speaker roles were added. There is no name
  // snapshot, so only fixed role labels can identify a speaker.
  const legacy = turns.map(({ speaker, text, start, end }) => ({
    speaker,
    text,
    start,
    end,
  }));
  db.prepare(
    "UPDATE interview_transcripts SET segments=? WHERE interview=? AND version=2",
  ).run(JSON.stringify(legacy), id);
  assert.deepEqual(roles(reviewedInterviews(db, "lead", { id })[0]), [
    "unidentified",
    "unidentified",
    "interviewer",
    "unidentified",
    "unidentified",
    "candidate",
  ]);
  assert.deepEqual(roles(interview(db, "lead", id, 1)), expected);
});

test("a correction can return A to B to A with sealed links, fresh consent, active deduplication and a complete audit trail", (t) => {
  const { db, input, opening, person, add, submit } = example(t);
  // Emulate an existing installation with the original unique constraint.
  db.exec(`CREATE TABLE interview_recordings(
    id TEXT PRIMARY KEY, application TEXT NOT NULL REFERENCES applications(id),
    title TEXT NOT NULL, recordedAt TEXT NOT NULL, consentAt TEXT NOT NULL,
    createdBy TEXT NOT NULL REFERENCES users(id), mime TEXT NOT NULL,
    digest TEXT NOT NULL, bytes BLOB NOT NULL, UNIQUE(application,digest))`);
  const application = db
    .prepare("SELECT id FROM applications WHERE opening=? AND person=?")
    .get(opening, person);
  db.prepare(
    `INSERT INTO interview_recordings VALUES (
    'legacy-A', ?, 'Original topic', '', '2026-01-05T01:23:00Z', 'lead', 'audio/wav', ?, ?)`,
  ).run(application.id, hash(input.bytes), input.bytes);
  const roleB = add("fixed", 1, { restricted: true, grantCreator: true });
  submit("application", roleB, { name: "Taylor Example" });
  const personB = db
    .prepare("SELECT person FROM applications WHERE opening=?")
    .get(roleB).person;
  const existing = importInterview(db, "lead", input);
  assert.equal(existing.id, "legacy-A");
  assert.equal(existing.duplicate, true);
  const first = saveTranscript(db, "lead", {
    id: existing.id,
    version: existing.version,
    reviewed: true,
    segments: [cue],
  });
  const seal = (row) =>
    withdrawInterview(db, "lead", {
      id: row.id,
      version: row.version,
      confirm: true,
      reason: "Check application",
    }).receipt;
  const moveA = {
    id: seal(first),
    opening: roleB,
    person: personB,
    consent: true,
  };
  const second = restoreInterview(db, "lead", moveA);
  assert.throws(() => importInterview(db, "lead", input), { status: 409 });
  const notes = saveTranscript(db, "lead", {
    id: second.id,
    version: 0,
    segments: [{ ...cue, text: "B only" }],
    reviewed: true,
  });
  const moveB = { id: seal(notes), opening, person, consent: true };
  assert.throws(() => restoreInterview(db, "lead", moveA), { status: 404 });
  assert.throws(
    () => restoreInterview(db, "lead", { ...moveB, consent: false }),
    { status: 422 },
  );
  const fresh = restoreInterview(db, "lead", moveB);
  assert.equal(new Set([first.id, second.id, fresh.id]).size, 3);
  assert.equal(fresh.person, person);
  assert.equal(fresh.title, "");
  assert.equal(fresh.version, 0);
  assert.deepEqual(fresh.versions, []);
  assert.deepEqual(fresh.segments, []);
  assert.deepEqual(reviewedInterviews(db, "lead"), []);
  assert.deepEqual(interviewAudio(db, "lead", fresh.id).bytes, input.bytes);
  for (const old of [first, notes]) {
    assert.throws(() => interview(db, "lead", old.id, 1), { status: 404 });
    assert.throws(() => interviewAudio(db, "lead", old.id, "bytes=0-3"), {
      status: 404,
    });
    assert.throws(() => saveTranscript(db, "lead", old), { status: 404 });
  }
  assert.equal(restoreInterview(db, "lead", moveB).id, fresh.id);
  assert.equal(importInterview(db, "lead", input).id, fresh.id);
  assert.deepEqual(
    interviews(db, "lead").rows.map((r) => r.id),
    [fresh.id],
  );
  const audit = db
    .prepare(
      "SELECT interview,restoredAs FROM interview_withdrawals ORDER BY rowid",
    )
    .all();
  assert.deepEqual(audit, [
    { interview: first.id, restoredAs: second.id },
    { interview: second.id, restoredAs: fresh.id },
  ]);
  const retained = db
    .prepare(
      "SELECT count(*) AS n,count(DISTINCT digest) AS digests FROM interview_recordings",
    )
    .get();
  assert.deepEqual(retained, { n: 3, digests: 1 });
  assert.equal(
    db
      .prepare("SELECT digest FROM interview_recordings WHERE id=?")
      .get(first.id).digest,
    hash(input.bytes),
  );
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});

test("an active or pending recording cannot be displaced by correction", (t) => {
  const { db, input, opening, submit } = example(t);
  submit("application", opening, { name: "Taylor Example" });
  const person = db
    .prepare("SELECT person FROM applications WHERE opening=? AND person<>?")
    .get(opening, input.person).person;
  const one = importInterview(db, "lead", input);
  const two = importInterview(db, "lead", { ...input, person });
  const withdraw = (row) =>
    withdrawInterview(db, "lead", {
      id: row.id,
      version: 0,
      reason: "Confirm consent",
      confirm: true,
    }).receipt;
  const change = { id: withdraw(one), person, opening, consent: true };
  assert.throws(() => restoreInterview(db, "lead", change), { status: 409 });
  assert.equal(interview(db, "lead", two.id).id, two.id);
  withdraw(two);
  assert.throws(() => restoreInterview(db, "lead", change), { status: 409 });
  assert.equal(withdrawnInterviews(db, "lead").withdrawn.length, 2);
});

test("voice groups retain IDs when renamed, with individual review for overlap and ambiguous turns", (t) => {
  const { db, input } = example(t);
  const segments = [1, 2, 1, 2, 1, 2].map((voiceId, i) => ({
    start: i,
    end: i + 1,
    voiceId,
    speaker: "Speaker " + voiceId,
    text: "Turn " + i,
    ...(i === 2 ? { overlap: true } : i === 4 ? { uncertain: true } : {}),
  }));
  const row = importInterview(db, "lead", { ...input, segments });
  const groups = groupVoices(row.segments);
  assert.deepEqual(
    groups.map((g) => [g.count, g.flagged]),
    [
      [3, 2],
      [3, 0],
    ],
  );
  const assigned = nameVoice(
    segments,
    groups[0].key,
    "Jamie Example",
    "candidate",
  );
  const named = nameVoice(assigned, groups[1].key, "Robin", "interviewer");
  assert.deepEqual(
    segments.map((s) => s.speaker),
    [
      "Speaker 1",
      "Speaker 2",
      "Speaker 1",
      "Speaker 2",
      "Speaker 1",
      "Speaker 2",
    ],
  );
  assert.deepEqual(
    named.map((s) => s.speakerRole),
    [
      "candidate",
      "interviewer",
      "unidentified",
      "interviewer",
      "unidentified",
      "interviewer",
    ],
  );
  const reviewed = saveTranscript(db, "lead", {
    ...row,
    segments: named,
    reviewed: true,
  });
  assert.deepEqual(reviewedInterviews(db, "lead")[0].segments, named);
  assert.deepEqual(interview(db, "lead", reviewed.id, 1).segments, segments);
  assert.deepEqual(
    groupVoices(named).map((g) => g.key),
    groups.map((g) => g.key),
  );
  for (const patch of [
    { voiceId: -1 },
    { voiceId: "voice-2" },
    { overlap: 1 },
    { uncertain: "yes" },
  ])
    assert.throws(
      () =>
        saveTranscript(db, "lead", {
          ...reviewed,
          segments: [{ ...named[0], ...patch }],
        }),
      { status: 422 },
    );
});

test("bulk naming cannot change confirmed speaker roles, including legacy mixed roles", (t) => {
  const { db, input } = example(t);
  for (const group of [{ voiceId: 1 }, {}]) {
    const source = [
      {
        ...cue,
        ...group,
        start: 0,
        end: 1,
        speaker: "Same",
        speakerRole: "candidate",
      },
      {
        ...cue,
        ...group,
        start: 1,
        end: 2,
        speaker: "Same",
        speakerRole: "interviewer",
      },
      {
        ...cue,
        ...group,
        start: 2,
        end: 3,
        speaker: "Same",
        speakerRole: "unidentified",
        roleLocked: true,
      },
    ];
    const key = groupVoices(source)[0].key;
    for (const role of ["", "candidate", "interviewer"]) {
      const renamed = nameVoice(source, key, "New name", role);
      assert.deepEqual(
        renamed.map((t) => t.speakerRole),
        ["candidate", "interviewer", "unidentified"],
      );
    }
    if (group.voiceId) {
      const row = importInterview(db, "lead", {
        ...input,
        segments: source,
        reviewed: true,
      });
      const renamed = nameVoice(
        row.segments,
        key,
        "Jamie Example",
        "candidate",
      );
      saveTranscript(db, "lead", { ...row, segments: renamed, reviewed: true });
      const current = reviewedInterviews(db, "lead")[0].segments;
      assert.deepEqual(
        current.map((t) => t.speakerRole),
        ["candidate", "interviewer", "unidentified"],
      );
      assert.equal(current[2].roleLocked, true);
    }
  }
});

test("a merged legacy paragraph can be separated at a confirmed text cursor and time", () => {
  const original = [
    {
      ...cue,
      voiceId: 2,
      text: "What changed? 檔案重複咗。",
      rawText: "machine draft",
    },
  ];
  for (const [at, index] of [
    [0, 13],
    [1.7, 13],
    [0.9, 0],
    [0.9, 80],
  ])
    assert.equal(splitTurn(original, 0, at, index), null);
  const next = splitTurn(original, 0, 0.95, 13);
  assert.equal(next[0].text, "What changed?");
  assert.equal(next[0].end, 0.95);
  assert.equal(next[0].voiceId, 2);
  assert.equal(next[0].rawText, undefined);
  assert.deepEqual(next[1], {
    start: 0.95,
    end: 1.5,
    speaker: "",
    text: "檔案重複咗。",
  });
  assert.equal(original[0].rawText, "machine draft");
});

test("speaker count accepts auto by default and rejects malformed or out-of-range hints before launching inference", async () => {
  for (const speakerCount of [-1, 1.5, "2", 101, NaN, null])
    await assert.rejects(transcribeAudio({ speakerCount }), { status: 422 });
});

if (process.env.TALENT_TEST_INTERVIEW_WAV) {
  test("optional local inference on an operator-provided fictional WAV", async () => {
    const bytes = readFileSync(process.env.TALENT_TEST_INTERVIEW_WAV);
    const { segments, provider } = await transcribeAudio({
      bytes,
      mime: "audio/wav",
    });
    assert.match(provider, /Qwen3-ASR/);
    assert.ok(segments.length);
    for (const s of segments) {
      assert.ok(s.start >= 0 && s.end > s.start);
      assert.ok(s.text.trim() && s.speaker.trim());
    }
  });
}
