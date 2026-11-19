import { denied, requireThat } from "./store.mjs";
export function user(db, id) {
  const u = db
    .prepare("SELECT id,name,admin FROM users WHERE enabled=1 AND id=?")
    .get(id);
  if (!u) denied();
  return u;
}
export function grant(db, actor, kind, target, level) {
  db.prepare(
    "INSERT INTO grants VALUES(?,?,?,?) ON CONFLICT(actor,kind,target) DO UPDATE SET level=excluded.level",
  ).run(actor, kind, target, level);
}
function scopeLevel(db, a, kind, id) {
  return db
    .prepare("SELECT level FROM grants WHERE actor=? AND kind=? AND target=?")
    .get(a, kind, id)?.level;
}
function level(db, actor, kind, target, write) {
  const g = db
    .prepare("SELECT level FROM grants WHERE actor=? AND kind=? AND target=?")
    .get(actor, kind, target);
  return !!g && (!write || g.level === "manage");
}
export function clientAccess(db, a, id, write = false) {
  return (
    !!db.prepare("SELECT 1 FROM clients WHERE id=?").get(id) &&
    (user(db, a).admin || level(db, a, "client", id, write))
  );
}
export function batchAccess(db, a, id, write = false) {
  const b = db.prepare("SELECT client FROM batches WHERE id=?").get(id);
  return (
    !!b &&
    ((clientAccess(db, a, b.client, write) &&
      (user(db, a).admin ||
        scopeLevel(db, a, "client", b.client) !== "label")) ||
      level(db, a, "batch", id, write))
  );
}
export function openingAccess(db, a, o, write = false) {
  if (!o) return false;
  return (
    level(db, a, "opening", o.id, write) ||
    (!o.restricted &&
      clientAccess(db, a, o.client, write) &&
      (user(db, a).admin || scopeLevel(db, a, "client", o.client) !== "label"))
  );
}
export function opening(db, a, id, write = false) {
  const o = db.prepare("SELECT * FROM openings WHERE id=?").get(id);
  if (!openingAccess(db, a, o, write)) denied();
  return o;
}
export function visible(db, a) {
  const u = user(db, a);
  return db
    .prepare(
      `SELECT o.* FROM openings o WHERE
    EXISTS(SELECT 1 FROM grants g WHERE g.actor=? AND g.kind='opening' AND g.target=o.id)
    OR (o.restricted=0 AND (?=1 OR EXISTS(SELECT 1 FROM grants g WHERE g.actor=? AND g.kind='client' AND g.level!='label' AND g.target=o.client)))
    ORDER BY o.title,o.id`,
    )
    .all(a, u.admin, a);
}
export function authorizeContainer(db, a, client, batch) {
  const c = db.prepare("SELECT status FROM clients WHERE id=?").get(client);
  if (!c) denied();
  requireThat(c.status === "active", "客戶已結束或封存。");
  if (batch) {
    const b = db
      .prepare("SELECT client,status FROM batches WHERE id=?")
      .get(batch);
    if (!b || b.client !== client || !batchAccess(db, a, batch, true)) denied();
    requireThat(b.status === "active", "批次已完成或封存。");
  } else if (!clientAccess(db, a, client, true)) denied();
}
