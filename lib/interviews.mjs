import { opening, openingAccess, visible } from "./scope.mjs";
import { speakerRoleAtReview, speakerRoles } from "./interviews-speakers.mjs";
import {
  hash,
  instant,
  now,
  requireThat as check,
  required,
  uid,
} from "./store.mjs";

// As with source documents, old workspaces need no migration until the first upload.
function installed(db, table = "interview_recordings") {
  return db
    .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
    .get(table);
}

function install(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS interview_recordings(
      id TEXT PRIMARY KEY,
      application TEXT NOT NULL REFERENCES applications(id),
      title TEXT NOT NULL,
      recordedAt TEXT NOT NULL,
      consentAt TEXT NOT NULL,
      createdBy TEXT NOT NULL REFERENCES users(id),
      mime TEXT NOT NULL,
      dedupKey TEXT NOT NULL,
      digest TEXT GENERATED ALWAYS AS (substr(dedupKey,1,64)) VIRTUAL,
      bytes BLOB NOT NULL,
      UNIQUE(application, dedupKey)
    );
    CREATE TABLE IF NOT EXISTS interview_transcripts(
      interview TEXT NOT NULL REFERENCES interview_recordings(id),
      version INTEGER NOT NULL,
      author TEXT NOT NULL REFERENCES users(id),
      savedAt TEXT NOT NULL,
      provider TEXT NOT NULL,
      reviewed INTEGER NOT NULL CHECK(reviewed IN (0,1)),
      segments TEXT NOT NULL,
      PRIMARY KEY(interview,version)
    );
    CREATE TABLE IF NOT EXISTS interview_withdrawals(
      id TEXT PRIMARY KEY,
      interview TEXT NOT NULL REFERENCES interview_recordings(id),
      version INTEGER NOT NULL,
      consentAt TEXT NOT NULL,
      withdrawnAt TEXT NOT NULL,
      withdrawnBy TEXT NOT NULL REFERENCES users(id),
      reason TEXT NOT NULL,
      restoredAs TEXT REFERENCES interview_recordings(id),
      restoredAt TEXT,
      restoredBy TEXT REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS interview_withdrawals_source
      ON interview_withdrawals(interview);
  `);
  // Preserve the existing unique index without rebuilding the audio BLOBs.
  // The first 64 characters always remain the original SHA-256 fingerprint.
  if (
    !db
      .pragma("table_info(interview_recordings)")
      .some((c) => c.name === "dedupKey")
  ) {
    db.exec(`ALTER TABLE interview_recordings RENAME COLUMN digest TO dedupKey;
      ALTER TABLE interview_recordings ADD COLUMN digest TEXT
        GENERATED ALWAYS AS (substr(dedupKey,1,64)) VIRTUAL;`);
  }
}

// A correction opens a separate record under the right application. The old
// link stays closed, even when both openings are visible to the same person.
function active(db) {
  return installed(db, "interview_withdrawals")
    ? `NOT EXISTS (SELECT 1 FROM interview_withdrawals w
      WHERE w.interview=r.id AND (w.restoredAs IS NULL OR w.restoredAs<>r.id))`
    : "1";
}

export const audioLimit = 128 * 1024 * 1024;

function audioType(bytes) {
  check(Buffer.isBuffer(bytes) && bytes.length > 12, "請提供有效錄音。", 422);
  check(bytes.length <= audioLimit, "錄音上限為 128 MB。", 413);
  const first = bytes.toString("latin1", 0, 12);
  if (first.startsWith("RIFF") && first.endsWith("WAVE") && bytes.length > 44)
    return "audio/wav";
  if (first.startsWith("OggS")) return "audio/ogg";
  if (first.startsWith("fLaC")) return "audio/flac";
  if (first.slice(4, 8) === "ftyp") return "audio/mp4";
  if (bytes.readUInt32BE() === 0x1a45dfa3) return "audio/webm";
  if (
    first.startsWith("ID3") ||
    (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
  )
    return "audio/mpeg";
  check(false, "請選擇 WAV、MP3、M4A、WebM、OGG 或 FLAC 錄音。", 415);
}

function normalizeSegments(input, reviewed, fromEngine, candidate) {
  check(Array.isArray(input) && input.length, "請先填寫逐字稿。", 422);
  return input.map((s, i) => {
    check(
      Number.isFinite(s?.start) &&
        s.start >= 0 &&
        Number.isFinite(s.end) &&
        s.end > s.start &&
        (!i || s.start >= input[i - 1].start),
      "請按時間排序，並檢查每段的起止時間。",
      422,
    );
    check(
      typeof s.text === "string" && s.text.trim() && s.text.length <= 16000,
      "第 " + (i + 1) + " 段須有內容，最多 16,000 字。",
      422,
    );
    check(
      typeof s.speaker === "string" &&
        s.speaker.length <= 100 &&
        (!reviewed || s.speaker.trim()),
      "請確認第 " + (i + 1) + " 段的發言者。",
      422,
    );
    check(
      s.speakerRole === undefined || speakerRoles.includes(s.speakerRole),
      "請選擇有效的發言者身分。",
      422,
    );
    check(
      (s.voiceId === undefined ||
        (Number.isSafeInteger(s.voiceId) && s.voiceId > 0)) &&
        (s.overlap === undefined || typeof s.overlap === "boolean") &&
        (s.roleLocked === undefined ||
          (s.roleLocked === true && speakerRoles.includes(s.speakerRole))) &&
        (s.uncertain === undefined || typeof s.uncertain === "boolean"),
      "發言者分組資料無效。",
      422,
    );
    const role =
      s.speakerRole ??
      (reviewed
        ? s.overlap || s.uncertain
          ? "unidentified"
          : speakerRoleAtReview(s.speaker, candidate)
        : undefined);
    return {
      start: s.start,
      end: s.end,
      speaker: s.speaker.trim(),
      ...(s.voiceId ? { voiceId: s.voiceId } : {}),
      ...(s.roleLocked ? { roleLocked: true } : {}),
      ...(s.overlap ? { overlap: true } : {}),
      ...(s.uncertain ? { uncertain: true } : {}),
      ...(role ? { speakerRole: role } : {}),
      text: s.text.trim(),
      ...(fromEngine && typeof s.rawText === "string"
        ? { rawText: s.rawText }
        : {}),
    };
  });
}

// Consent can be renewed after the upload. Keep the first timestamp for
// recordings whose original meeting date is unknown.
const originalUpload =
  "coalesce((SELECT min(h.consentAt) FROM interview_withdrawals h WHERE h.interview=r.id),r.consentAt)";

function summarySql(db) {
  const uploadedAt = installed(db, "interview_withdrawals")
    ? originalUpload
    : "r.consentAt";
  return `SELECT r.id,r.title,nullif(r.recordedAt,'') AS recordedAt,r.consentAt,${uploadedAt} AS uploadedAt,r.mime,length(r.bytes) AS size,
  u.name AS createdBy,ap.opening,ap.person,p.name AS candidate,o.title AS openingTitle,o.ref,
  coalesce(t.version,0) AS version,t.provider,t.savedAt,
  CASE WHEN t.segments IS NOT NULL AND t.segments<>'[]' THEN 1 ELSE 0 END AS hasTranscript,
  CASE WHEN t.reviewed=1 THEN t.savedAt END AS reviewedAt,
  CASE WHEN t.reviewed=1 THEN editor.name END AS reviewer
  FROM interview_recordings r
  JOIN applications ap ON ap.id=r.application
  JOIN openings o ON o.id=ap.opening JOIN people p ON p.id=ap.person
  JOIN users u ON u.id=r.createdBy
  LEFT JOIN interview_transcripts t ON t.interview=r.id AND t.version=(
    SELECT max(v.version) FROM interview_transcripts v WHERE v.interview=r.id)
  LEFT JOIN users editor ON editor.id=t.author`;
}

function head(db, actor, id, write = false) {
  const row =
    typeof id === "string" &&
    installed(db) &&
    db.prepare(summarySql(db) + " WHERE r.id=? AND " + active(db)).get(id);
  check(row, "找不到面談。", 404);
  const o = opening(db, actor, row.opening, write);
  return { ...row, canWrite: openingAccess(db, actor, o, true) };
}

function summaries(db, actor, filters, reviewedOnly) {
  if (!installed(db)) return [];
  return db
    .prepare(
      summarySql(db) +
        `
    WHERE ${active(db)} AND (@opening='' OR ap.opening=@opening) AND (@person='' OR ap.person=@person)
      AND (@id='' OR r.id=@id) AND (@reviewed=0 OR t.reviewed=1)
    ORDER BY coalesce(nullif(r.recordedAt,''),uploadedAt) DESC,r.id`,
    )
    .all({
      opening: filters.opening || "",
      person: filters.person || "",
      id: filters.id || "",
      reviewed: +reviewedOnly,
    })
    .filter((row) =>
      openingAccess(
        db,
        actor,
        db
          .prepare("SELECT id,client,restricted FROM openings WHERE id=?")
          .get(row.opening),
      ),
    );
}

function interviewOpenings(db, actor, filters = {}) {
  const people = db.prepare(`SELECT p.id,p.name,
    CASE WHEN count(*) OVER (PARTITION BY lower(trim(p.name))) > 1
         THEN substr(p.id,-8) END AS localRef
    FROM applications ap
    JOIN people p ON p.id=ap.person WHERE ap.opening=? ORDER BY p.name,p.id`);
  return visible(db, actor)
    .filter((o) => !filters.opening || o.id === filters.opening)
    .map((o) => ({
      id: o.id,
      title: o.title,
      ref: o.ref,
      canWrite: openingAccess(db, actor, o, true),
      people: people
        .all(o.id)
        .filter((p) => !filters.person || p.id === filters.person),
    }))
    .filter((o) => !filters.person || o.people.length);
}

export function interviews(db, actor, filters = {}) {
  return {
    openings: interviewOpenings(db, actor, filters),
    rows: summaries(db, actor, filters, false),
  };
}

function segmentsAt(db, id, version) {
  if (!version) return [];
  const row = db
    .prepare(
      "SELECT segments,reviewed FROM interview_transcripts WHERE interview=? AND version=?",
    )
    .get(id, version);
  check(row, "找不到此版本。", 404);
  const segments = JSON.parse(row.segments);
  // Old approvals contain only a label. A later profile rename must never
  // turn a previously unidentified voice into a candidate statement.
  return row.reviewed
    ? segments.map((s) => ({
        ...s,
        speakerRole: s.speakerRole ?? speakerRoleAtReview(s.speaker),
      }))
    : segments;
}

// Only the current, human-approved revision is eligible for downstream use.
// A new draft immediately withdraws any older approval from this query.
export function reviewedInterviews(db, actor, filters = {}) {
  return summaries(db, actor, filters, true).map((row) => ({
    ...row,
    segments: segmentsAt(db, row.id, row.version),
  }));
}

export function interview(db, actor, id, revision) {
  const row = head(db, actor, id);
  const versions = db
    .prepare(
      `SELECT t.version,t.provider,t.savedAt,t.reviewed,u.name AS author
    FROM interview_transcripts t JOIN users u ON u.id=t.author
    WHERE t.interview=? ORDER BY t.version DESC`,
    )
    .all(id);
  const selected = revision == null ? row.version : Number(revision);
  check(
    selected === row.version || versions.some((v) => v.version === selected),
    "找不到此版本。",
    404,
  );
  return { ...row, versions, selected, segments: segmentsAt(db, id, selected) };
}

export function checkPlaybackAccess(db, actor, id) {
  head(db, actor, id);
}

export function interviewAudio(db, actor, id, range) {
  const { size, mime } = head(db, actor, id);
  let start = 0,
    end = size - 1;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!m || (!m[1] && !m[2])) return { status: 416, size };
    start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    if (m[1] && m[2]) end = Math.min(end, Number(m[2]));
    if (start > end) return { status: 416, size };
  }
  const { bytes } = db
    .prepare(
      "SELECT substr(bytes,?,?) AS bytes FROM interview_recordings WHERE id=?",
    )
    .get(start + 1, end - start + 1, id);
  return { status: range ? 206 : 200, start, end, size, bytes, mime };
}

export function checkTranscriptionAccess(db, actor, id, version) {
  const row = head(db, actor, id, true);
  check(version === row.version, "逐字稿已更新，請重新載入。");
}

export function audioForTranscription(db, actor, id, version) {
  checkTranscriptionAccess(db, actor, id, version);
  return db
    .prepare("SELECT bytes,mime FROM interview_recordings WHERE id=?")
    .get(id);
}

// The provider is supplied only by trusted import and transcription code.
export function saveTranscript(
  db,
  actor,
  { id, version, segments, reviewed = false },
  provider,
) {
  return db
    .transaction(() => {
      const row = head(db, actor, id, true);
      check(row.version === version, "逐字稿已更新，請重新載入。");
      check(typeof reviewed === "boolean", "覆核狀態無效。", 422);
      db.prepare(
        `INSERT INTO interview_transcripts
      (interview,version,author,savedAt,provider,reviewed,segments)
      VALUES(?,?,?,?,?,?,?)`,
      ).run(
        id,
        version + 1,
        actor,
        now(),
        required(provider || row.provider || "人手記錄", "來源"),
        +reviewed,
        JSON.stringify(
          normalizeSegments(segments, reviewed, !!provider, row.candidate),
        ),
      );
      return interview(db, actor, id);
    })
    .immediate();
}

function destination(db, actor, data) {
  opening(db, actor, required(data.opening, "職位"), true);
  const ap = db
    .prepare("SELECT id FROM applications WHERE opening=? AND person=?")
    .get(data.opening, required(data.person, "候選人"));
  check(ap, "請選擇已申請此職位的候選人。", 422);
  check(data.consent === true, "請先確認已獲錄音及本機轉錄同意。", 422);
  return ap.id;
}

export function importInterview(db, actor, data) {
  return db
    .transaction(() => {
      const application = destination(db, actor, data);
      const mime = audioType(data.bytes);
      const digest = hash(data.bytes);
      install(db);
      const old = db
        .prepare(
          `SELECT r.id, ${active(db)} AS available FROM interview_recordings r WHERE application=? AND dedupKey=?`,
        )
        .get(application, digest);
      check(!old || old.available, "此錄音已撤回，請到「已撤回錄音」處理。");
      if (old) return { ...interview(db, actor, old.id), duplicate: true };
      const id = uid("interview");
      db.prepare(
        `INSERT INTO interview_recordings
      (id,application,title,recordedAt,consentAt,createdBy,mime,dedupKey,bytes)
      VALUES(?,?,?,?,?,?,?,?,?)`,
      ).run(
        id,
        application,
        data.title ? required(data.title, "面談主題") : "",
        data.recordedAt ? instant(data.recordedAt) : "",
        now(),
        actor,
        mime,
        digest,
        data.bytes,
      );
      if (data.segments?.length)
        return saveTranscript(
          db,
          actor,
          {
            id,
            version: 0,
            segments: data.segments,
            reviewed: data.reviewed ?? false,
          },
          data.provider || "匯入逐字稿",
        );
      return interview(db, actor, id);
    })
    .immediate();
}

// The recovery queue has no media, title, transcript or direct playback link.
// Only managers of the original opening may see its withdrawal reason.
export function withdrawnInterviews(db, actor) {
  const openings = interviewOpenings(db, actor).filter(
    (o) => o.canWrite && o.people.length,
  );
  if (!installed(db, "interview_withdrawals"))
    return { openings, withdrawn: [] };
  const authorized = new Set(openings.map((o) => o.id));
  const withdrawn = db
    .prepare(
      `SELECT w.id, w.reason, w.withdrawnAt, u.name AS withdrawnBy,
      nullif(r.recordedAt,'') AS recordedAt, ${originalUpload} AS uploadedAt,
      ap.opening, ap.person, p.name AS candidate, o.title AS openingTitle, o.ref
    FROM interview_withdrawals w
    JOIN interview_recordings r ON r.id=w.interview
    JOIN applications ap ON ap.id=r.application
    JOIN people p ON p.id=ap.person
    JOIN openings o ON o.id=ap.opening
    JOIN users u ON u.id=w.withdrawnBy
    WHERE w.restoredAs IS NULL
    ORDER BY w.withdrawnAt DESC`,
    )
    .all()
    .filter((row) => authorized.has(row.opening));
  return { openings, withdrawn };
}

export function withdrawInterview(db, actor, { id, version, reason, confirm }) {
  return db
    .transaction(() => {
      const row = head(db, actor, id, true);
      check(version === row.version, "逐字稿已更新，請重新載入。");
      check(confirm === true, "請確認撤回整段錄音及所有逐字稿版本。", 422);
      const note = required(reason, "撤回原因");
      install(db);
      const receipt = uid("withdrawal");
      db.prepare(
        `INSERT INTO interview_withdrawals
      (id,interview,version,consentAt,withdrawnAt,withdrawnBy,reason)
      VALUES(?,?,?,?,?,?,?)`,
      ).run(receipt, id, version, row.consentAt, now(), actor, note);
      return { withdrawn: true, receipt };
    })
    .immediate();
}

export function restoreInterview(db, actor, data) {
  return db
    .transaction(() => {
      // The receipt binds recovery to the exact withdrawal. A repeat of the
      // same correction may reopen its result only while it is still current.
      const source =
        installed(db, "interview_withdrawals") &&
        db
          .prepare(
            `SELECT r.id,r.application,r.digest,ap.opening,w.version,w.restoredAs,w.restoredBy
       FROM interview_withdrawals w
       JOIN interview_recordings r ON r.id=w.interview
       JOIN applications ap ON ap.id=r.application
       WHERE w.id=?`,
          )
          .get(data.id);
      check(source, "找不到已撤回的錄音。", 404);
      opening(db, actor, source.opening, true);
      const application = destination(db, actor, data);
      if (source.restoredAs) {
        const current =
          source.restoredAs !== source.id &&
          source.restoredBy === actor &&
          db
            .prepare(
              `SELECT 1 FROM interview_recordings r
            WHERE r.id=? AND r.application=? AND NOT EXISTS (
              SELECT 1 FROM interview_withdrawals w WHERE w.interview=r.id)`,
            )
            .get(source.restoredAs, application);
        check(current, "找不到已撤回的錄音。", 404);
        return { ...interview(db, actor, source.restoredAs), duplicate: true };
      }
      const at = now();
      let id = source.id;
      if (source.application === application) {
        db.prepare(
          "UPDATE interview_recordings SET consentAt=? WHERE id=?",
        ).run(at, id);
        // Renew consent without reinstating old approval or accepting a stale
        // draft / inference that started before withdrawal.
        const previous = segmentsAt(db, id, source.version);
        db.prepare(
          `INSERT INTO interview_transcripts
        (interview,version,author,savedAt,provider,reviewed,segments)
        VALUES(?,?,?,?,?,0,?)`,
        ).run(
          id,
          source.version + 1,
          actor,
          at,
          "重新確認同意",
          JSON.stringify(previous),
        );
      } else {
        install(db);
        // A prior correction can return to this application. Retire only a
        // permanently sealed key, never an active or pending recording. The
        // original ID, recording digest, bytes and transcript history remain
        // unchanged. The new ID claims the live key in the same transaction.
        db.prepare(
          `UPDATE interview_recordings AS r SET dedupKey=r.digest||':'||r.id
          WHERE r.application=? AND r.dedupKey=? AND EXISTS (
            SELECT 1 FROM interview_withdrawals w
            WHERE w.interview=r.id AND w.restoredAs<>r.id)`,
        ).run(application, source.digest);
        const occupied = db
          .prepare(
            "SELECT 1 FROM interview_recordings WHERE application=? AND dedupKey=?",
          )
          .get(application, source.digest);
        check(!occupied, "目標申請已有相同錄音，請先核對錄音及撤回紀錄。");
        // Do not disclose the source application's notes, title, audit data or
        // prior approvals to readers of the corrected application.
        id = uid("interview");
        db.prepare(
          `INSERT INTO interview_recordings
        (id,application,title,recordedAt,consentAt,createdBy,mime,dedupKey,bytes)
        SELECT ?,?,'',recordedAt,?,?,mime,digest,bytes
        FROM interview_recordings WHERE id=?`,
        ).run(id, application, at, actor, source.id);
      }
      db.prepare(
        `UPDATE interview_withdrawals SET restoredAs=?, restoredAt=?, restoredBy=? WHERE id=?`,
      ).run(id, at, actor, data.id);
      return interview(db, actor, id);
    })
    .immediate();
}
