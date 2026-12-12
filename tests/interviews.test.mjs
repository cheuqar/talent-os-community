import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setup } from "./support.mjs";
import { grant } from "../lib/scope.mjs";
import { asrStatus, transcribeAudio } from "../lib/interviews-asr.mjs";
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
  assert.throws(() => restoreInterview(db, "second", change), { status: 404 });
  grant(db, "second", "opening", target, null);
  assert.throws(() => interview(db, "second", result.id), { status: 403 });
  assert.equal(
    db
      .prepare("SELECT restoredAs FROM interview_withdrawals WHERE id=?")
      .get(receipt).restoredAs,
    result.id,
  );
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
