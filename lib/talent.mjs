import { profileRevision } from "./profile-version.mjs";
import { contentLookup } from "./localized-content.mjs";
import { clientLevel, openingAccess, user, visible } from "./scope.mjs";
import { history, project } from "./timeline.mjs";
import { Problem, now, localDay, requireThat as check } from "./store.mjs";

export const maxCvBytes = 10 * 1024 * 1024;
export function canCreateTalent(db, actor) {
  return Boolean(
    user(db, actor).admin ||
    db
      .prepare("SELECT 1 FROM grants WHERE actor=? AND level='manage' LIMIT 1")
      .get(actor),
  );
}

function talentScope(db, actor, person = null) {
  const openings = visible(db, actor);
  const byOpening = new Map(openings.map((o) => [o.id, o]));
  const applications = db
    .prepare(
      `
    SELECT a.id, a.opening, a.person, p.name FROM applications a
    JOIN people p ON p.id=a.person
    JOIN json_each(?) v ON v.value=a.opening
    WHERE (? IS NULL OR a.person=?) ORDER BY p.name,a.id
  `,
    )
    .all(JSON.stringify([...byOpening.keys()]), person, person);
  const profiles = db
    .prepare(
      `
    SELECT p.id,p.name,f.headline,f.background,cv.filename
    FROM pool_profiles f JOIN people p ON p.id=f.person
    LEFT JOIN candidate_cvs cv ON cv.person=f.person
    WHERE f.curator=? AND (? IS NULL OR p.id=?)
  `,
    )
    .all(actor, person, person);
  const people = new Map(
    profiles.map((p) => [p.id, { ...p, curated: true, applications: [] }]),
  );
  const clientNames = new Map();
  for (const ap of applications) {
    const o = byOpening.get(ap.opening);
    if (!clientNames.has(o.client)) {
      clientNames.set(
        o.client,
        clientLevel(db, actor, o.client)
          ? db.prepare("SELECT name FROM clients WHERE id=?").get(o.client).name
          : "",
      );
    }
    if (!people.has(ap.person))
      people.set(ap.person, {
        id: ap.person,
        name: ap.name,
        curated: false,
        applications: [],
      });
    people.get(ap.person).applications.push({
      id: ap.id,
      opening: o.id,
      title: o.title,
      clientName: clientNames.get(o.client),
    });
  }
  return people;
}

export function talentDirectory(
  db,
  actor,
  { q = "", page = 1 } = {},
  locale = "zh-HK",
) {
  const localized = contentLookup(db, locale);
  const term = q.trim().toLocaleLowerCase();
  const rows = [...talentScope(db, actor).values()]
    .filter((p) =>
      [
        p.name,
        p.headline,
        p.background,
        ...p.applications.flatMap((a) => [a.title, a.clientName]),
      ].some(
        (v) =>
          v?.toLocaleLowerCase().includes(term) ||
          localized(v)?.toLocaleLowerCase().includes(term),
      ),
    )
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name, "zh-HK") || a.id.localeCompare(b.id),
    );
  const size = 20;
  const current = Math.min(
    Math.max(1, parseInt(page) || 1),
    Math.max(1, Math.ceil(rows.length / size)),
  );
  return {
    rows: rows
      .slice((current - 1) * size, current * size)
      .map(({ background, ...p }) => p),
    total: rows.length,
    page: current,
    size,
    canCreate: canCreateTalent(db, actor),
  };
}

export function talentProfile(db, actor, id) {
  const person = talentScope(db, actor, id).get(id);
  if (!person) throw new Problem(404, "找不到這位人才。");
  if (person.curated) {
    person.cvHistory = db
      .prepare(
        `SELECT version,filename,archivedAt FROM candidate_cv_history
         WHERE person=? ORDER BY version DESC`,
      )
      .all(id);
    person.cvVersion =
      person.filename !== null ? (person.cvHistory[0]?.version ?? 0) + 1 : 0;
  }
  if (person.curated) person.profileVersion = profileRevision(db, id);
  person.canRename = person.curated && canRenameTalent(db, actor, id);
  person.canClaim = !person.curated && canClaimTalent(db, actor, id);
  const at = now();
  for (const a of person.applications) {
    const state = project(history(db, a.opening), at);
    const cycles = Object.values(state.cycles)
      .filter((c) => c.application === a.id)
      .sort((x, y) => y.number - x.number);
    a.rounds = cycles.map((c) => {
      const placement = Object.values(state.placements).find(
        (p) => p.cycle === c.id,
      );
      const offer = Object.values(state.offers)
        .filter((o) => o.cycle === c.id)
        .sort((x, y) => y.revision - x.revision)[0];
      const expired = offer?.state === "issued" && offer.expires < localDay(at);
      return {
        number: c.number,
        active: c.active,
        stage:
          placement?.state || (expired ? "expired" : offer?.state) || "applied",
        date:
          placement?.ended ||
          placement?.actual ||
          placement?.planned ||
          offer?.expires ||
          null,
        revision: offer?.revision || 0,
      };
    });
  }
  return person;
}

export function canRenameTalent(db, actor, person) {
  const roles = db
    .prepare(
      "SELECT o.id,o.client,o.restricted FROM openings o JOIN applications a ON a.opening=o.id WHERE a.person=?",
    )
    .all(person);
  return roles.every((o) => openingAccess(db, actor, o, true));
}

export function canClaimTalent(db, actor, person) {
  if (db.prepare("SELECT 1 FROM pool_profiles WHERE person=?").get(person))
    return false;
  const first = db
    .prepare(
      `SELECT e.actor,o.id,o.client,o.restricted FROM applications a
    JOIN events e ON e.opening=a.opening AND e.kind='application' AND json_extract(e.payload,'$.application')=a.id
    JOIN openings o ON o.id=a.opening WHERE a.person=? ORDER BY e.seq LIMIT 1`,
    )
    .get(person);
  return Boolean(
    first && first.actor === actor && openingAccess(db, actor, first, true),
  );
}

export function ownsProfile(db, actor, person) {
  return Boolean(
    db
      .prepare(
        `SELECT 1 FROM pool_profiles p JOIN users u ON u.id=p.curator
         WHERE p.person=? AND p.curator=? AND u.enabled=1`,
      )
      .get(person, actor),
  );
}

export function parseCvVersion(value, allowEmptyProfile = false) {
  check(
    typeof value === "string" &&
      /^(0|[1-9][0-9]*)$/.test(value) &&
      Number.isSafeInteger(Number(value)) &&
      (allowEmptyProfile || value !== "0"),
    "履歷版本無效。",
    422,
  );
  return Number(value);
}

function currentCvVersion(db, person) {
  return (
    db
      .prepare(
        `SELECT COALESCE((SELECT MAX(version) FROM candidate_cv_history
                        WHERE person=c.person),0)+1 AS version
         FROM candidate_cvs c WHERE person=?`,
      )
      .get(person)?.version ?? 0
  );
}

function archivedCv(db, person, version) {
  check(Number.isSafeInteger(version) && version > 0, "履歷版本無效。", 422);
  const prior = db
    .prepare(
      "SELECT filename,bytes FROM candidate_cv_history WHERE person=? AND version=?",
    )
    .get(person, version);
  if (!prior) throw new Problem(404, "找不到這個履歷版本。");
  return prior;
}

export function candidateCv(db, actor, person, version = null) {
  return db.transaction(() => {
    check(ownsProfile(db, actor, person), "找不到這份履歷。", 404);
    const current = currentCvVersion(db, person);
    check(current, "找不到這份履歷。", 404);
    // A pinned download must still return the selected file after a replacement.
    if (version !== null && version !== current)
      return archivedCv(db, person, version);
    return db
      .prepare("SELECT filename,bytes FROM candidate_cvs WHERE person=?")
      .get(person);
  })();
}

function validateUpload({ filename, bytes }) {
  check(Buffer.isBuffer(bytes), "請選擇 PDF 履歷。", 422);
  check(bytes.length <= maxCvBytes, "履歷檔案上限為 10 MB。", 413);
  check(
    bytes.subarray(0, 5).toString("ascii") === "%PDF-",
    "請選擇 PDF 履歷。",
    422,
  );
  const name =
    typeof filename === "string" && filename.split(/[\\/]/).pop()?.trim();
  check(
    name &&
      name.length <= 180 &&
      !/[\u0000-\u001f\u007f]/.test(name) &&
      /\.pdf$/i.test(name),
    "請使用有效的 PDF 檔案名稱。",
    422,
  );
  return { filename: name, bytes };
}

function writeCv(db, actor, person, expectedVersion, upload, restoredFrom) {
  return db
    .transaction(() => {
      check(ownsProfile(db, actor, person), "沒有此項操作權限。", 403);
      const file = upload && validateUpload(upload);
      check(
        Number.isSafeInteger(expectedVersion) && expectedVersion >= 0,
        "履歷版本無效。",
        422,
      );
      const current = currentCvVersion(db, person);
      check(
        current === expectedVersion,
        "履歷已更新。請重新載入並核對最新版本。",
      );
      const next = file || archivedCv(db, person, restoredFrom);
      // restoredFrom identifies the archived source of the *next* version.
      // Both uploads and restores preserve the file they supersede.
      if (current)
        db.prepare(
          `INSERT INTO candidate_cv_history
             (person,version,filename,bytes,archivedAt,archivedBy,restoredFrom)
           SELECT person,?,filename,bytes,?,?,? FROM candidate_cvs WHERE person=?`,
        ).run(current, now(), actor, restoredFrom, person);
      db.prepare(
        `INSERT INTO candidate_cvs(person,filename,bytes) VALUES(?,?,?)
         ON CONFLICT(person) DO UPDATE SET filename=excluded.filename,bytes=excluded.bytes`,
      ).run(person, next.filename, next.bytes);
      return { version: current + 1 };
    })
    .immediate();
}

export function replaceCv(
  db,
  actor,
  person,
  filename,
  bytes,
  expectedVersion = 0,
) {
  return writeCv(db, actor, person, expectedVersion, { filename, bytes }, null);
}

export function restoreCv(db, actor, person, version, expectedVersion) {
  return writeCv(db, actor, person, expectedVersion, null, version);
}
