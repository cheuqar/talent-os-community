import Database from "better-sqlite3";
import { mkdirSync, chmodSync, lstatSync, statSync } from "node:fs";
import path from "node:path";
import {
  randomUUID,
  randomBytes,
  createHash,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";

export const uid = (prefix) => prefix + "-" + randomUUID();
export const now = () => new Date().toISOString();
export const hash = (value) => createHash("sha256").update(value).digest("hex");
export function fingerprint(value) {
  const sort = (x) =>
    Array.isArray(x)
      ? x.map(sort)
      : x && typeof x === "object"
        ? Object.fromEntries(
            Object.keys(x)
              .sort()
              .map((k) => [k, sort(x[k])]),
          )
        : x;
  return hash(JSON.stringify(sort(value)));
}
export class Problem extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function requireThat(ok, message, status = 409) {
  if (!ok) throw new Problem(status, message);
}
export const denied = () => {
  throw new Problem(403, "沒有此項操作權限。");
};
export function required(value, label) {
  requireThat(
    typeof value === "string" && value.trim().length > 0 && value.length <= 500,
    "請填寫" + label + "（最多 500 字）。",
    422,
  );
  return value.trim();
}
export function instant(value) {
  requireThat(
    typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d\d:\d\d)$/.test(value) &&
      Number.isFinite(Date.parse(value)),
    "請選擇有效時間。",
    422,
  );
  return new Date(value).toISOString();
}
export function day(value) {
  requireThat(
    typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().startsWith(value),
    "請選擇有效日期。",
    422,
  );
  return value;
}
export const localDay = (t) =>
  new Date(Date.parse(t) + 8 * 3600000).toISOString().slice(0, 10);
export const midnight = (d) => instant(day(d) + "T00:00:00+08:00");
function workspaceFile(name) {
  requireThat(
    typeof name === "string" && /^[a-zA-Z0-9_-]+$/.test(name),
    "Invalid workspace name",
    422,
  );
  return path.resolve("data", name, "portfolio.sqlite");
}

// Operate only on an explicitly named existing copy. No migrations or
// automatic workspace creation while preparing a restored database.
export function prepareRestoredWorkspace(name) {
  const file = workspaceFile(name);
  const dir = lstatSync(path.dirname(file), { throwIfNoEntry: false });
  const entry = lstatSync(file, { throwIfNoEntry: false });
  requireThat(
    dir?.isDirectory() && entry?.isFile() && entry.nlink === 1,
    "Supply an existing workspace with its own copy of portfolio.sqlite.",
  );
  const db = new Database(file, { fileMustExist: true });
  try {
    return db
      .transaction(() => {
        requireThat(
          db.pragma("integrity_check", { simple: true }) === "ok" &&
            db
              .prepare(
                "SELECT count(*) FROM sqlite_schema WHERE type='table' AND name IN ('users','sessions','openings','events')",
              )
              .pluck()
              .get() === 4,
          "Workspace integrity or schema check failed. Keep this copy offline.",
        );
        return db.prepare("DELETE FROM sessions").run().changes;
      })
      .exclusive();
  } finally {
    db.close();
  }
}

export function connect(filename) {
  if (!filename) {
    filename = workspaceFile(process.env.TALENT_WORKSPACE || "local");
    mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
  }
  const db = new Database(filename);
  if (filename !== ":memory:") chmodSync(filename, 0o600);
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 10000");
  db.pragma("journal_mode = WAL");
  migrateWorkspace(db);
  return db;
}
export function migrateWorkspace(db) {
  if (db.pragma("user_version", { simple: true }) === 6) return;
  db.transaction(() => {
    const v = db.pragma("user_version", { simple: true });
    if (v === 6) return;
    if (v === 5) return cvHistory();
    if (v === 4) return talentFiles();
    if (v === 3) {
      poolProfiles();
      return;
    }
    if (v === 2) {
      contacts();
      return;
    }
    if (v === 1) {
      extend();
      return;
    }
    requireThat(v === 0, "Unsupported workspace version", 500);
    db.exec(`
    CREATE TABLE users(id TEXT PRIMARY KEY, name TEXT NOT NULL, secret TEXT NOT NULL, admin INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE sessions(token TEXT PRIMARY KEY, actor TEXT NOT NULL REFERENCES users, expires TEXT NOT NULL);
    CREATE TABLE clients(id TEXT PRIMARY KEY, name TEXT NOT NULL, ref TEXT NOT NULL);
    CREATE TABLE batches(id TEXT PRIMARY KEY, client TEXT NOT NULL REFERENCES clients, name TEXT NOT NULL, ref TEXT NOT NULL, brief TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', version INTEGER NOT NULL DEFAULT 1, UNIQUE(id,client));
    CREATE TABLE openings(id TEXT PRIMARY KEY, client TEXT NOT NULL REFERENCES clients, title TEXT NOT NULL, ref TEXT NOT NULL, restricted INTEGER NOT NULL, brief TEXT NOT NULL, nextAction TEXT NOT NULL, deadline TEXT, version INTEGER NOT NULL DEFAULT 0, UNIQUE(id,client));
    CREATE INDEX openings_client ON openings(client,ref);
    CREATE TABLE grants(actor TEXT NOT NULL REFERENCES users, kind TEXT NOT NULL, target TEXT NOT NULL, level TEXT NOT NULL CHECK(level IN ('label','read','manage')), PRIMARY KEY(actor,kind,target));
    CREATE TABLE people(id TEXT PRIMARY KEY,name TEXT NOT NULL);
    CREATE TABLE applications(id TEXT PRIMARY KEY,opening TEXT NOT NULL REFERENCES openings,person TEXT NOT NULL REFERENCES people, UNIQUE(opening,person));
    CREATE TABLE intake(client TEXT NOT NULL REFERENCES clients,request TEXT NOT NULL,line TEXT NOT NULL,fingerprint TEXT NOT NULL,opening TEXT NOT NULL REFERENCES openings,PRIMARY KEY(client,request,line));
    CREATE TABLE receipts(actor TEXT NOT NULL REFERENCES users, id TEXT NOT NULL, op TEXT NOT NULL,target TEXT NOT NULL,fingerprint TEXT NOT NULL,result TEXT NOT NULL,PRIMARY KEY(actor,id));
    CREATE TABLE terms(offer TEXT PRIMARY KEY,body TEXT NOT NULL);
    CREATE TABLE reasons(id TEXT PRIMARY KEY,body TEXT NOT NULL);
    CREATE TABLE events(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL,opening TEXT NOT NULL REFERENCES openings,version INTEGER NOT NULL,kind TEXT NOT NULL, effective TEXT NOT NULL,recorded TEXT NOT NULL,actor TEXT NOT NULL REFERENCES users,command TEXT NOT NULL, reason TEXT NOT NULL,corrects TEXT REFERENCES events(id), payload TEXT NOT NULL, UNIQUE(opening,version));
    CREATE INDEX timeline ON events(opening,effective,seq);
    CREATE UNIQUE INDEX one_correction ON events(corrects) WHERE corrects IS NOT NULL;
    CREATE TRIGGER no_event_update BEFORE UPDATE ON events BEGIN SELECT RAISE(ABORT,'immutable event'); END;
    CREATE TRIGGER no_event_delete BEFORE DELETE ON events BEGIN SELECT RAISE(ABORT,'immutable event'); END;
    CREATE TRIGGER opening_client BEFORE UPDATE OF client ON openings BEGIN SELECT RAISE(ABORT,'immutable issuing client'); END;
    CREATE TRIGGER batch_client BEFORE UPDATE OF client ON batches BEGIN SELECT RAISE(ABORT,'immutable issuing client'); END;
    CREATE TRIGGER same_client BEFORE INSERT ON events WHEN NEW.kind='membership' AND json_extract(NEW.payload,'$.batch') IS NOT NULL AND NOT EXISTS(SELECT 1 FROM batches b JOIN openings o ON b.client=o.client WHERE b.id=json_extract(NEW.payload,'$.batch') AND o.id=NEW.opening) BEGIN SELECT RAISE(ABORT,'invalid membership'); END;
    PRAGMA user_version=1;
    `);
    extend();
  }).immediate();
  function extend() {
    db.exec(`
      ALTER TABLE clients ADD COLUMN status TEXT NOT NULL DEFAULT 'active';
      ALTER TABLE clients ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
      CREATE TABLE container_events(seq INTEGER PRIMARY KEY, container TEXT NOT NULL, action TEXT NOT NULL, actor TEXT NOT NULL REFERENCES users, command TEXT NOT NULL, recorded TEXT NOT NULL, reason TEXT NOT NULL REFERENCES reasons);
      CREATE TRIGGER no_container_update BEFORE UPDATE ON container_events BEGIN SELECT RAISE(ABORT,'immutable event'); END;
      CREATE TRIGGER no_container_delete BEFORE DELETE ON container_events BEGIN SELECT RAISE(ABORT,'immutable event'); END;
      CREATE UNIQUE INDEX cycle_number ON events(opening,json_extract(payload,'$.application'),json_extract(payload,'$.number')) WHERE kind='application';
      CREATE UNIQUE INDEX offer_revision ON events(opening,json_extract(payload,'$.cycle'),json_extract(payload,'$.revision')) WHERE kind='issue';
      CREATE UNIQUE INDEX placement_per_cycle ON events(opening,json_extract(payload,'$.cycle')) WHERE kind='accept';
      CREATE UNIQUE INDEX placement_id ON events(json_extract(payload,'$.placement')) WHERE kind='accept';
      PRAGMA user_version=2;
    `);
    contacts();
  }
  function contacts() {
    db.exec(`ALTER TABLE clients ADD COLUMN owner TEXT REFERENCES users;
      ALTER TABLE batches ADD COLUMN owner TEXT REFERENCES users;
      ALTER TABLE batches ADD COLUMN coordinator TEXT NOT NULL DEFAULT '';
      ALTER TABLE batches ADD COLUMN deadline TEXT;
      UPDATE clients SET owner=(SELECT actor FROM receipts WHERE op='client' AND json_extract(result,'$.id')=clients.id LIMIT 1);
      UPDATE batches SET owner=(SELECT actor FROM receipts WHERE op='batch' AND json_extract(result,'$.id')=batches.id LIMIT 1);
      PRAGMA user_version=3;`);
    poolProfiles();
  }
  function poolProfiles() {
    db.exec(`CREATE TABLE pool_profiles(person TEXT PRIMARY KEY REFERENCES people, curator TEXT NOT NULL REFERENCES users, headline TEXT NOT NULL, background TEXT NOT NULL);
      PRAGMA user_version=4;`);
    talentFiles();
  }
  function talentFiles() {
    db.exec(`CREATE TABLE IF NOT EXISTS candidate_cvs(person TEXT PRIMARY KEY REFERENCES people(id), filename TEXT NOT NULL, bytes BLOB NOT NULL);
      CREATE INDEX IF NOT EXISTS applications_person ON applications(person);
      CREATE INDEX IF NOT EXISTS profiles_curator ON pool_profiles(curator);
      PRAGMA user_version=5;`);
    cvHistory();
  }
  function cvHistory() {
    // Leave current PDFs in place. Their first replacement archives version 1.
    db.exec(`CREATE TABLE candidate_cv_history(
      person TEXT NOT NULL REFERENCES candidate_cvs(person),
      version INTEGER NOT NULL CHECK(version > 0),
      filename TEXT NOT NULL,
      bytes BLOB NOT NULL,
      archivedAt TEXT NOT NULL,
      archivedBy TEXT NOT NULL REFERENCES users(id),
      restoredFrom INTEGER CHECK(restoredFrom < version),
      PRIMARY KEY(person,version),
      FOREIGN KEY(person,restoredFrom) REFERENCES candidate_cv_history(person,version)
    );
    PRAGMA user_version=6;`);
  }
}
export function addUser(db, id, name, password, admin = false) {
  const salt = randomBytes(16).toString("hex");
  db.prepare("INSERT INTO users(id,name,secret,admin) VALUES(?,?,?,?)").run(
    id,
    name,
    salt + ":" + scryptSync(password, salt, 64).toString("hex"),
    +admin,
  );
}
const memoryInstances = new WeakMap();
function sessionBinding(db, nonce) {
  // Bind a cookie to both the workspace path and its physical file. The
  // ledger stores the digest of the complete cookie, so changing the
  // binding on a copied cookie cannot match the copied session row.
  if (db.memory) {
    if (!memoryInstances.has(db)) memoryInstances.set(db, randomUUID());
    return fingerprint([nonce, memoryInstances.get(db)]);
  }
  const file = path.resolve(db.name);
  const entry = statSync(file, { bigint: true, throwIfNoEntry: false });
  requireThat(entry?.isFile(), "請登入工作區。", 401);
  return fingerprint([nonce, file, String(entry.dev), String(entry.ino)]);
}
export function login(db, id, password) {
  const u = db.prepare("SELECT * FROM users WHERE enabled=1 AND id=?").get(id);
  const [salt, key] = (u?.secret || "dummy:" + "00".repeat(64)).split(":");
  const valid = timingSafeEqual(
    scryptSync(password, salt, 64),
    Buffer.from(key, "hex"),
  );
  requireThat(valid && u, "帳戶或密碼不正確。", 401);
  const save = db.prepare("INSERT INTO sessions VALUES(?,?,?)");
  const nonce = randomBytes(32).toString("hex");
  const token = nonce + sessionBinding(save.database, nonce);
  db.prepare("DELETE FROM sessions WHERE expires<=?").run(now());
  save.run(hash(token), id, new Date(Date.now() + 12 * 3600000).toISOString());
  return token;
}
export function actor(db, token) {
  const active = db.prepare(
    "SELECT u.id FROM sessions s JOIN users u ON u.id=s.actor WHERE s.token=? AND s.expires>? AND u.enabled=1",
  );
  requireThat(
    typeof token === "string" &&
      /^[a-f0-9]{128}$/.test(token) &&
      token.slice(64) === sessionBinding(active.database, token.slice(0, 64)),
    "請登入工作區。",
    401,
  );
  const row = active.get(hash(token), now());
  requireThat(row, "請登入工作區。", 401);
  return row.id;
}
