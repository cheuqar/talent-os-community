import { createHash } from "node:crypto";
import { clientLevel, openingAccess } from "./scope.mjs";
import { Problem } from "./store.mjs";

export function importDocument(db, { kind, target, title, filename, bytes }) {
  if (!["client", "opening"].includes(kind))
    throw new Error("Invalid document scope");
  const table = kind === "client" ? "clients" : "openings";
  if (!db.prepare("SELECT id FROM " + table + " WHERE id=?").get(target))
    throw new Error("Unknown document owner");
  db.exec(
    "CREATE TABLE IF NOT EXISTS source_documents(id INTEGER PRIMARY KEY, kind TEXT NOT NULL,target TEXT NOT NULL,title TEXT NOT NULL,filename TEXT NOT NULL,digest TEXT NOT NULL,bytes BLOB NOT NULL,UNIQUE(kind,target,digest))",
  );
  const digest = createHash("sha256").update(bytes).digest("hex");
  db.prepare(
    "INSERT INTO source_documents(kind,target,title,filename,digest,bytes) VALUES(?,?,?,?,?,?) ON CONFLICT(kind,target,digest) DO NOTHING",
  ).run(kind, target, title, filename, digest, bytes);
}
function scopedDocuments(db, actor, id) {
  if (
    !db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='source_documents'",
      )
      .get()
  )
    return id ? missing() : [];
  const rows = db
    .prepare(
      "SELECT id,kind,target,title,filename FROM source_documents " +
        (id ? "WHERE id=?" : "ORDER BY title,id"),
    )
    .all(...(id ? [id] : []));
  const allowed = rows.filter((row) =>
    row.kind === "client"
      ? ["manage", "read"].includes(clientLevel(db, actor, row.target))
      : openingAccess(
          db,
          actor,
          db.prepare("SELECT * FROM openings WHERE id=?").get(row.target),
        ),
  );
  if (!id) return allowed;
  if (!allowed.length) return missing();
  return allowed[0];
}

export function documentFile(db, actor, id) {
  const doc = scopedDocuments(db, actor, id);
  const { bytes } = db
    .prepare("SELECT bytes FROM source_documents WHERE id=?")
    .get(doc.id);
  return { ...doc, bytes };
}

// Keep the original JSON download contract for existing clients.
export function documents(db, actor, id) {
  if (!id) return scopedDocuments(db, actor);
  const { bytes, ...doc } = documentFile(db, actor, id);
  return { ...doc, content: bytes.toString("base64") };
}
function missing() {
  throw new Problem(404, "找不到文件。");
}
