import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { connect } from "../lib/store.mjs";
import { seedDemo, installDemoInterview } from "../lib/fixture.mjs";
import { previewEvidence } from "../lib/assistant.mjs";
import {
  interview,
  interviewAudio,
  interviews,
  reviewedInterviews,
  saveTranscript,
  withdrawInterview,
} from "../lib/interviews.mjs";

function beforeInterview(db) {
  // Reconstruct the previous release only in this test's disposable database.
  seedDemo(db);
  db.exec(`
    DROP TABLE interview_withdrawals;
    DROP TABLE interview_transcripts;
    DROP TABLE interview_recordings;
    DELETE FROM community_example WHERE fixture='north-pier-opening-shift';
  `);
}

test("Morgan's reviewed demo has playable audio and two candidate-only citations", (t) => {
  const db = connect(":memory:");
  t.after(() => db.close());
  const { openings } = seedDemo(db);
  const rows = reviewedInterviews(db, "lead");
  assert.equal(rows.length, 1);
  const [clip] = rows;
  assert.equal(clip.opening, openings[0]);
  assert.equal(clip.candidate, "Morgan Lau");
  assert.equal(clip.title, "Opening shift handover");
  assert.equal(interview(db, "lead", clip.id).canWrite, true);
  assert.equal(clip.version, 1);
  assert.deepEqual(
    clip.segments.map((s) => [s.start, s.end, s.voiceId, s.speakerRole]),
    [
      [0, 4, 1, "interviewer"],
      [4, 11, 2, "candidate"],
      [11, 14, 1, "interviewer"],
      [14, 24, 2, "candidate"],
    ],
  );
  const audio = interviewAudio(db, "lead", clip.id);
  assert.equal(audio.mime, "audio/mpeg");
  assert.deepEqual(
    audio.bytes,
    readFileSync(
      new URL("../fixtures/north-pier/opening-shift.mp3", import.meta.url),
    ),
  );
  assert.equal(interview(db, "audit", clip.id).canWrite, false);
  assert.deepEqual(interviews(db, "sales").rows, []);
  assert.throws(() => interviewAudio(db, "sales", clip.id), { status: 403 });

  const selection = { id: clip.id, version: 1, part: 0 };
  const preview = previewEvidence(
    db,
    "lead",
    {
      language: "en",
      workflow: "interview-debrief",
      opening: clip.opening,
      people: [{ id: clip.person, interview: selection }],
      question: "",
    },
    "fictional-session",
  );
  assert.deepEqual(
    preview.sources.map((source) => [source.id, source.text, source.link]),
    [1, 3].map((index) => [
      "A" + (index + 2),
      clip.segments[index].text,
      {
        view: "interviews",
        params: { id: clip.id, t: clip.segments[index].start, revision: 1 },
      },
    ]),
  );
});

test("a marked previous demo upgrades once and preserves edits and withdrawals on reopen", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "north-pier-"));
  const file = join(dir, "portfolio.sqlite");
  let db = connect(file);
  t.after(() => {
    if (db.open) db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  function reopen() {
    db.close();
    db = connect(file);
    return installDemoInterview(db);
  }
  beforeInterview(db);
  assert.equal(reopen(), true);
  const [clip] = reviewedInterviews(db, "lead");
  const { id, version, segments } = clip;
  segments[1].text = "Demo editor's correction.";
  const draft = saveTranscript(db, "lead", { id, version, segments });
  assert.equal(reopen(), false);
  assert.deepEqual(reviewedInterviews(db, "lead"), []);
  assert.deepEqual(interview(db, "lead", id), draft);

  withdrawInterview(db, "lead", {
    id,
    version: draft.version,
    confirm: true,
    reason: "Fictional withdrawal",
  });
  assert.equal(reopen(), false);
  // Even a pre-install manual upload that lacks the new marker stays sealed.
  db.exec(
    "DELETE FROM community_example WHERE fixture='north-pier-opening-shift'",
  );
  assert.equal(reopen(), false);
  assert.deepEqual(interviews(db, "lead").rows, []);
  assert.throws(() => interviewAudio(db, "lead", id), { status: 404 });
  assert.equal(
    db.prepare("SELECT count(*) FROM interview_recordings").pluck().get(),
    1,
  );
});

test("an unmarked lookalike or a reassigned name never receives the recording", (t) => {
  const db = connect(":memory:");
  t.after(() => db.close());
  beforeInterview(db);
  const untouched = () => {
    const changes = () => db.prepare("SELECT total_changes()").pluck().get();
    const before = changes();
    assert.equal(installDemoInterview(db), false);
    assert.equal(changes(), before);
    assert.deepEqual(interviews(db, "lead").rows, []);
  };
  db.exec("UPDATE people SET name='Other applicant' WHERE name='Morgan Lau'");
  db.exec("UPDATE people SET name='Morgan Lau' WHERE name='Casey Yan'");
  untouched();
  db.exec("UPDATE people SET name='Casey Yan' WHERE name='Morgan Lau'");
  db.exec("UPDATE people SET name='Morgan Lau' WHERE name='Other applicant'");
  db.exec("DELETE FROM community_example");
  untouched();
  db.exec("DROP TABLE community_example");
  untouched();
});
