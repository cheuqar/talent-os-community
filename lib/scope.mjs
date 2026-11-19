import { history, project } from "./timeline.mjs";
import { now, denied, requireThat } from "./store.mjs";
export function user(db, id) {
  const u = db
    .prepare("SELECT id,name,admin FROM users WHERE enabled=1 AND id=?")
    .get(id);
  if (!u) denied();
  return u;
}
export function grant(db, actor, kind, target, level) {
  requireThat(
    ["client", "batch", "opening"].includes(kind),
    "Unknown grant type.",
    422,
  );
  requireThat(
    level === null ||
      ["manage", "read"].includes(level) ||
      (level === "label" && kind !== "opening"),
    "Choose an access level supported by this record.",
    422,
  );
  db.transaction(() => {
    const previous = scopeLevel(db, actor, kind, target);
    if (level === null)
      db.prepare(
        "DELETE FROM grants WHERE actor=? AND kind=? AND target=?",
      ).run(actor, kind, target);
    else
      db.prepare(
        "INSERT INTO grants VALUES(?,?,?,?) ON CONFLICT(actor,kind,target) DO UPDATE SET level=excluded.level",
      ).run(actor, kind, target, level);
    if (previous !== "manage" || level === "manage" || kind === "batch") return;
    const affected =
      kind === "opening"
        ? db.prepare("SELECT * FROM openings WHERE id=?").all(target)
        : db
            .prepare("SELECT * FROM openings WHERE client=? AND restricted=0")
            .all(target);
    const at = now();
    for (const o of affected) {
      if (openingAccess(db, actor, o, true)) continue;
      const state = project(history(db, o.id), at);
      const hasTask = Object.values(state.tasks).some(
        (t) => !t.done && t.owner === actor,
      );
      const hasReservation = Object.values(state.placements).some(
        (p) => p.state === "pending" && p.owner === actor,
      );
      requireThat(
        !hasTask && !hasReservation,
        "Hand over or resolve outstanding work for " +
          o.title +
          " (" +
          o.id +
          ") before reducing access.",
      );
    }
  }).immediate();
}
function scopeLevel(db, actor, kind, id) {
  return db
    .prepare("SELECT level FROM grants WHERE actor=? AND kind=? AND target=?")
    .get(actor, kind, id)?.level;
}
export function clientLevel(db, a, id) {
  if (!db.prepare("SELECT 1 FROM clients WHERE id=?").get(id)) return null;
  return user(db, a).admin ? "manage" : scopeLevel(db, a, "client", id);
}
export function batchLevel(db, a, id) {
  const b = db.prepare("SELECT client FROM batches WHERE id=?").get(id);
  if (!b) return null;
  const inherited = clientLevel(db, a, b.client),
    direct = scopeLevel(db, a, "batch", id);
  if (inherited === "manage" || direct === "manage") return "manage";
  if (inherited === "read") return "read";
  return direct;
}
export function clientAccess(db, a, id, write = false) {
  const access = clientLevel(db, a, id);
  return write ? access === "manage" : !!access;
}
export function batchAccess(db, a, id, write = false) {
  const access = batchLevel(db, a, id);
  return write ? access === "manage" : !!access;
}
export function openingAccess(db, a, o, write = false) {
  if (!o) return false;
  const direct = scopeLevel(db, a, "opening", o.id);
  if (direct === "manage" || (!write && direct === "read")) return true;
  if (o.restricted) return false;
  const inherited = clientLevel(db, a, o.client);
  return inherited === "manage" || (!write && inherited === "read");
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
    EXISTS(SELECT 1 FROM grants g WHERE g.actor=? AND g.kind='opening' AND g.level IN ('manage','read') AND g.target=o.id)
    OR (o.restricted=0 AND (?=1 OR EXISTS(SELECT 1 FROM grants g WHERE g.actor=? AND g.kind='client' AND g.level!='label' AND g.target=o.client)))
    ORDER BY o.title,o.id`,
    )
    .all(a, u.admin, a);
}
export function authorizeContainer(db, a, client, batch, requireActive = true) {
  const c = db.prepare("SELECT status FROM clients WHERE id=?").get(client);
  if (!c) denied();
  if (batch) {
    const b = db
      .prepare("SELECT client,status FROM batches WHERE id=?")
      .get(batch);
    if (!b || b.client !== client || !batchAccess(db, a, batch, true)) denied();
    if (requireActive) requireThat(b.status === "active", "批次已完成或封存。");
  } else if (!clientAccess(db, a, client, true)) denied();
  if (requireActive) requireThat(c.status === "active", "客戶已結束或封存。");
}
