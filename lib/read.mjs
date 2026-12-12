import {
  now,
  localDay,
  instant,
  midnight,
  requireThat as check,
  denied,
} from "./store.mjs";
import {
  user,
  visible,
  clientAccess,
  clientLevel,
  batchLevel,
  batchAccess,
  opening,
  openingAccess,
} from "./scope.mjs";
import {
  history,
  project,
  counts,
  liveOffers,
  isReplacementVacancy,
  levels,
  ownRecord,
} from "./timeline.mjs";

function labels(db, a, o, s) {
  const client = clientAccess(db, a, o.client)
    ? db.prepare("SELECT id,name,ref FROM clients WHERE id=?").get(o.client)
    : null;
  const batch =
    s.batch && batchAccess(db, a, s.batch)
      ? db.prepare("SELECT id,name,ref FROM batches WHERE id=?").get(s.batch)
      : null;
  return { client, batch };
}
function summary(db, a, o, s) {
  const { client, batch } = labels(db, a, o, s);
  if (s.briefRevision)
    o = {
      ...o,
      ...JSON.parse(
        db.prepare("SELECT body FROM reasons WHERE id=?").get(s.briefRevision)
          .body,
      ),
    };
  return {
    id: o.id,
    title: o.title,
    ref: o.ref,
    canWrite: !!openingAccess(db, a, o, true),
    restricted: !!o.restricted,
    version: o.version,
    client,
    batch,
    owner: s.owner,
    brief: o.brief,
    ownerName:
      db.prepare("SELECT name FROM users WHERE id=?").get(s.owner)?.name ||
      s.owner,
    deadline: o.deadline,
    nextAction: o.nextAction,
    status: s.status,
    mode: s.mode,
    ...counts(s),
  };
}
export function rollup(rows) {
  const r = {
    openings: rows.length,
    fixed: 0,
    unknown: 0,
    rolling: 0,
    target: 0,
    filled: 0,
    reserved: 0,
    available: 0,
    held: 0,
    observedFilled: 0,
    observedReserved: 0,
    byMode: {
      unknown: { filled: 0, reserved: 0 },
      rolling: { filled: 0, reserved: 0 },
    },
  };
  for (const x of rows) {
    check(levels.includes(x.mode), "目標類別無效。");
    r[x.mode]++;
    if (x.mode === "fixed")
      for (const k of ["target", "filled", "reserved", "available", "held"])
        r[k] += x[k];
    else {
      r.byMode[x.mode].filled += x.filled;
      r.byMode[x.mode].reserved += x.reserved;
      r.observedFilled += x.filled;
      r.observedReserved += x.reserved;
    }
  }
  return r;
}
export function containerDetail(db, a, kind, id) {
  const isClient = kind === "client";
  const level = isClient ? clientLevel(db, a, id) : batchLevel(db, a, id);
  if (!level) denied();
  const table = isClient ? "clients" : "batches";
  if (level === "label")
    return db
      .prepare("SELECT id,name,ref FROM " + table + " WHERE id=?")
      .get(id);
  const fields = isClient
    ? "id,name,ref,status,version,owner"
    : "id,name,ref,status,version,owner,brief,coordinator,deadline";
  const row = db
    .prepare("SELECT " + fields + " FROM " + table + " WHERE id=?")
    .get(id);
  if (!isClient) {
    const { client } = db
      .prepare("SELECT client FROM batches WHERE id=?")
      .get(id);
    if (clientAccess(db, a, client)) {
      row.parent = db
        .prepare("SELECT id,name,ref FROM clients WHERE id=?")
        .get(client);
      row.client = client;
    }
  }
  return { ...row, canWrite: level === "manage" };
}
export function catalog(db, a) {
  const clients = db
    .prepare("SELECT * FROM clients ORDER BY name,id")
    .all()
    .filter((c) => clientAccess(db, a, c.id, true));
  const batches = db
    .prepare("SELECT * FROM batches ORDER BY name,id")
    .all()
    .filter((b) => batchAccess(db, a, b.id, true));
  const candidates = db
    .prepare("SELECT id,name FROM users WHERE enabled=1 ORDER BY name")
    .all();
  return {
    clients: clients.map((c) => ({
      ...c,
      owners: candidates.filter((u) => clientAccess(db, u.id, c.id, true)),
    })),
    batches: batches.map((b) => containerDetail(db, a, "batch", b.id)),
  };
}
export function portfolio(db, a, q = {}) {
  const at = q.at ? instant(q.at) : now(),
    known = q.known ? instant(q.known) : now();
  const rows = [];
  for (const o of visible(db, a)) {
    const s = project(history(db, o.id, known), at);
    if (!s.exists) continue;
    const x = summary(db, a, o, s);
    if (
      (q.client && x.client?.id !== q.client) ||
      (q.batch && x.batch?.id !== q.batch)
    )
      continue;
    if (
      q.archive === "only"
        ? s.status !== "archived"
        : q.archive !== "all" && s.status === "archived"
    )
      continue;
    if ((q.owner && q.owner !== x.owner) || (q.status && q.status !== x.status))
      continue;
    if (
      q.q &&
      ![
        x.id,
        x.title,
        x.ref,
        x.client?.name,
        x.client?.ref,
        x.batch?.name,
        x.owner,
      ].some((v) => v?.toLowerCase().includes(q.q.toLowerCase()))
    )
      continue;
    rows.push(x);
  }
  const page = Math.max(1, Number.parseInt(q.page) || 1),
    size = 20;
  const groups = new Set(
    rows.map((x) => [x.client?.id || "", x.batch?.id || ""].join("/")),
  );
  return {
    rows: rows.slice((page - 1) * size, page * size),
    total: rows.length,
    page,
    size,
    groups: groups.size,
    totals: rollup(rows),
  };
}
export function directory(db, a, q = {}) {
  const grouped = new Map(),
    at = now();
  let direct = false;
  for (const o of visible(db, a)) {
    const s = project(history(db, o.id), at);
    if (!s.exists || s.status === "archived") continue;
    const x = summary(db, a, o, s);
    if (!x.client) {
      direct = true;
      continue;
    }
    if (
      q.q &&
      ![x.id, x.title, x.ref, x.client.name, x.client.ref, x.batch?.name].some(
        (v) => v?.toLowerCase().includes(q.q.toLowerCase()),
      )
    )
      continue;
    if (!grouped.has(x.client.id))
      grouped.set(x.client.id, { ...x.client, rows: [], batches: new Set() });
    const c = grouped.get(x.client.id);
    c.rows.push(x);
    if (x.batch) c.batches.add(x.batch.id);
  }
  const clients = [...grouped.values()].sort(
    (x, y) => x.name.localeCompare(y.name) || x.id.localeCompare(y.id),
  );
  const page = Math.max(1, parseInt(q.page) || 1),
    size = 10;
  return {
    page,
    size,
    total: clients.length,
    clients: clients
      .slice((page - 1) * size, page * size)
      .map(({ rows, batches, ...c }) => ({
        ...c,
        totals: rollup(rows),
        batchCount: batches.size,
      })),
    direct,
  };
}
export function detail(db, a, id) {
  const o = opening(db, a, id),
    events = history(db, id),
    s = project(events, now());
  check(s.exists, "此職位尚未生效。", 404);
  const people = db
    .prepare(
      "SELECT ap.id,p.id person,p.name FROM applications ap JOIN people p ON p.id=ap.person WHERE ap.opening=? ORDER BY p.name",
    )
    .all(id);
  const canWrite = openingAccess(db, a, o, true);
  const owners = canWrite
    ? db
        .prepare("SELECT id,name FROM users WHERE enabled=1 ORDER BY name")
        .all()
        .filter((u) => openingAccess(db, u.id, o, true))
    : [];
  for (const f of Object.values(s.offers))
    f.terms =
      db.prepare("SELECT body FROM terms WHERE offer=?").get(f.id)?.body || "";
  const { batch: unused, ...state } = s;
  const ledger = events.map((e) => {
    const note = db
      .prepare("SELECT body FROM reasons WHERE id=?")
      .get(e.reason);
    const payload = { ...e.payload };
    if (
      e.kind === "membership" &&
      payload.batch &&
      !batchAccess(db, a, payload.batch)
    )
      delete payload.batch;
    return {
      id: e.id,
      kind: e.kind,
      effective: e.effective,
      recorded: e.recorded,
      actor: e.actor,
      reason: note?.body || "",
      payload,
      corrects: e.corrects,
    };
  });
  return {
    ...summary(db, a, o, s),
    state,
    replacementVacancies: Object.values(s.seats)
      .filter(isReplacementVacancy)
      .map((x) => x.id),
    people,
    owners,
    canWrite,
    events: ledger,
    exposure: liveOffers(s).filter(
      (x) =>
        x.expires >=
        new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Hong_Kong" }).format(
          new Date(),
        ),
    ).length,
  };
}
export function candidates(db, a) {
  const found = new Map();
  for (const o of visible(db, a))
    for (const p of db
      .prepare(
        "SELECT p.* FROM people p JOIN applications ap ON ap.person=p.id WHERE ap.opening=?",
      )
      .all(o.id))
      found.set(p.id, p);
  for (const p of db
    .prepare(
      "SELECT p.id,p.name,f.headline,f.background FROM pool_profiles f JOIN people p ON p.id=f.person WHERE f.curator=?",
    )
    .all(a))
    found.set(p.id, p);
  return [...found.values()].sort((x, y) => x.name.localeCompare(y.name));
}
function taskRow(db, a, o, s, t) {
  const placement = ownRecord(s.placements, t.placement),
    cycle = ownRecord(s.cycles, placement?.cycle);
  check(placement && cycle, "找不到這項跟進。", 404);
  const candidate = db
    .prepare(
      "SELECT p.name FROM applications ap JOIN people p ON p.id=ap.person WHERE ap.id=? AND ap.opening=?",
    )
    .get(cycle.application, o.id).name;
  const { client, batch } = labels(db, a, o, s);
  const canReadCoordinator =
    t.party === "client" &&
    batch &&
    ["manage", "read"].includes(batchLevel(db, a, batch.id));
  const coordinator = canReadCoordinator
    ? db.prepare("SELECT coordinator FROM batches WHERE id=?").get(batch.id)
        .coordinator
    : "";
  return {
    ...t,
    opening: o.id,
    title: o.title,
    ref: o.ref,
    candidate,
    client,
    batch,
    contact:
      t.party === "candidate"
        ? candidate
        : coordinator || client?.name || "客戶",
    ownerName: db.prepare("SELECT name FROM users WHERE id=?").get(t.owner)
      .name,
    placementStatus: placement.state,
    cycle: cycle.number,
  };
}
export function followup(db, a, id, task) {
  const o = opening(db, a, id),
    s = project(history(db, id), now()),
    t = ownRecord(s.tasks, task);
  check(t, "找不到這項跟進。", 404);
  return {
    ...taskRow(db, a, o, s, t),
    version: o.version,
    canWrite: !!openingAccess(db, a, o, true),
  };
}
export function work(db, a) {
  const tasks = [];
  for (const o of visible(db, a)) {
    const s = project(history(db, o.id), now());
    for (const t of Object.values(s.tasks).filter((x) => !x.done))
      tasks.push(taskRow(db, a, o, s, t));
  }
  return tasks.sort(
    (x, y) => x.due.localeCompare(y.due) || x.id.localeCompare(y.id),
  );
}
export function report(db, a, q) {
  const from = midnight(q.from),
    until = midnight(q.until),
    known = q.known ? instant(q.known) : now();
  check(until > from, "結束日期必須在開始日期之後。", 422);
  const close = new Date(Date.parse(until) - 1).toISOString();
  const rows = [],
    starts = [];
  for (const o of visible(db, a)) {
    const events = history(db, o.id, known);
    const matches = (s) =>
      (!q.client ||
        (s.exists && clientAccess(db, a, o.client) && o.client === q.client)) &&
      (!q.batch || (batchAccess(db, a, q.batch) && s.batch === q.batch));
    const s = project(events, close);
    if (s.exists && matches(s))
      rows.push({
        ...summary(db, a, o, s),
        version: Math.max(
          ...events.filter((e) => e.effective <= close).map((e) => e.version),
        ),
        seats: Object.values(s.seats)
          .filter((x) => x.state !== "retired")
          .map((x) => ({
            id: x.id,
            state: x.state,
            placement: ["reserved", "filled"].includes(x.state)
              ? x.lastPlacement
              : null,
          })),
      });
    const superseded = new Set(events.map((e) => e.corrects).filter(Boolean));
    const active = events.filter((e) => !superseded.has(e.id));
    for (const e of active.filter(
      (e) => e.kind === "confirm" && e.effective >= from && e.effective < until,
    )) {
      // At equal instants record sequence decides whether a move preceded the start.
      const atStart = project(events, e.effective, e.seq);
      if (matches(atStart))
        starts.push({
          id: e.payload.placement,
          opening: o.id,
          title: o.title,
          mode: atStart.mode,
          actual: e.effective,
          ...labels(db, a, o, atStart),
        });
    }
  }
  return { rows, starts, totals: rollup(rows), known, from, until, close };
}

export function options(db, a, q = {}) {
  const clients = new Map(),
    batches = new Map(),
    openings = [];
  for (const o of visible(db, a)) {
    const events = history(db, o.id),
      s = project(events, now());
    if (!s.exists) continue;
    const x = summary(db, a, o, s);
    if (x.client) clients.set(x.client.id, x.client);
    if (q.client && x.client?.id !== q.client) continue;
    openings.push({
      id: o.id,
      title: o.title,
      ref: o.ref,
      batch: x.batch,
      version: o.version,
      canWrite: !!openingAccess(db, a, o, true),
    });
    if (q.historical === "1") {
      for (const id of new Set(
        events
          .filter((e) => e.kind === "membership")
          .map((e) => e.payload.batch)
          .filter(Boolean),
      )) {
        if (batchAccess(db, a, id))
          batches.set(id, {
            ...db.prepare("SELECT id,name,ref FROM batches WHERE id=?").get(id),
            parent: x.client,
          });
      }
    } else if (x.batch)
      batches.set(x.batch.id, { ...x.batch, parent: x.client });
  }
  return {
    clients: [...clients.values()],
    batches: [...batches.values()],
    openings,
  };
}

export function overview(db, actor, q = {}) {
  const at = now(),
    today = localDay(at),
    mine = q.mine === "1";
  const items = [];
  let openings = 0;
  const types = { followup: 0, offer: 0, expired: 0, start: 0, opening: 0 };
  for (const o of visible(db, actor)) {
    const s = project(history(db, o.id), at);
    if (!s.exists) continue;
    const meta = summary(db, actor, o, s);
    if (s.status === "active" && (!mine || s.owner === actor)) openings++;
    const names = new Map(
      db
        .prepare(
          "SELECT a.id,p.name FROM applications a JOIN people p ON p.id=a.person WHERE a.opening=?",
        )
        .all(o.id)
        .map((p) => [p.id, p.name]),
    );
    function add(kind, key, due, title, owner, extra = {}) {
      if (!due || (mine && owner !== actor) || !Object.hasOwn(types, kind))
        return;
      types[kind]++;
      items.push({
        kind,
        key,
        due,
        title,
        titleOfOpening: o.title,
        opening: o.id,
        client: meta.client?.name || "",
        ...extra,
      });
    }
    for (const task of Object.values(s.tasks)) {
      if (task.done) continue;
      const placement = ownRecord(s.placements, task.placement);
      const cycle = ownRecord(s.cycles, placement?.cycle);
      if (!cycle) continue;
      add(
        "followup",
        task.id,
        task.due,
        names.get(cycle.application),
        task.owner,
        { party: task.party, placementStatus: placement.state },
      );
    }
    for (const offer of liveOffers(s)) {
      const cycle = ownRecord(s.cycles, offer.cycle);
      if (!cycle) continue;
      add(
        offer.expires < today ? "expired" : "offer",
        offer.id,
        offer.expires,
        names.get(cycle.application),
        s.owner,
      );
    }
    for (const placement of Object.values(s.placements)) {
      const cycle = ownRecord(s.cycles, placement.cycle);
      if (cycle && placement.state === "pending")
        add(
          "start",
          placement.id,
          placement.planned,
          names.get(cycle.application),
          placement.owner,
        );
    }
    if (s.status === "active" && meta.nextAction)
      add("opening", o.id, meta.deadline, meta.nextAction, s.owner);
  }
  items.sort(
    (a, b) =>
      a.due.localeCompare(b.due) ||
      a.title.localeCompare(b.title, "zh-HK") ||
      a.key.localeCompare(b.key),
  );
  const filtered = items.filter(
    (i) =>
      (!Object.hasOwn(types, q.kind) || i.kind === q.kind) &&
      (q.when === "due"
        ? i.due <= today
        : q.when === "next"
          ? i.due > today
          : true),
  );
  const size = 8,
    page = Math.min(
      Math.max(1, parseInt(q.page) || 1),
      Math.max(1, Math.ceil(filtered.length / size)),
    );
  return {
    today,
    openings,
    types,
    due: items.filter((i) => i.due <= today).length,
    total: filtered.length,
    page,
    size,
    rows: filtered.slice((page - 1) * size, page * size),
  };
}
