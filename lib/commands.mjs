import { profileRevision } from "./profile-version.mjs";
import {
  uid,
  now,
  fingerprint,
  required,
  instant,
  day,
  localDay,
  requireThat as check,
  denied,
  Problem,
} from "./store.mjs";
import {
  user,
  grant,
  clientAccess,
  batchAccess,
  opening,
  openingAccess,
  authorizeContainer,
  visible,
} from "./scope.mjs";
import {
  history,
  project,
  levels,
  available,
  counts,
  isReplacementVacancy,
  ownRecord,
} from "./timeline.mjs";

import {
  canClaimTalent,
  canCreateTalent,
  canRenameTalent,
  ownsProfile,
} from "./talent.mjs";

const readBatch = (db, id) =>
  db.prepare("SELECT * FROM batches WHERE id=?").get(id);
function positive(n, zero = false) {
  check(
    Number.isSafeInteger(n) && n >= (zero ? 0 : 1),
    "請輸入有效的整數席位數目。",
    422,
  );
  return n;
}
function mode(m) {
  check(levels.includes(m), "請選擇目標類別。", 422);
  return m;
}
function author(db, a, op, target, p) {
  const u = user(db, a);
  if (op === "claimTalent") {
    if (!ownsProfile(db, a, target) && !canClaimTalent(db, a, target)) denied();
    return;
  }
  if (op === "talent" || op === "editTalent") {
    if (op === "talent" ? !canCreateTalent(db, a) : !ownsProfile(db, a, target))
      denied();
    return;
  }
  if (op === "client") {
    if (!u.admin) denied();
    return;
  }
  if (op === "intake") {
    if (!clientAccess(db, a, target)) denied();
    authorizeContainer(db, a, target, p.batch || null, false);
    return;
  }
  if (op === "batch") {
    if (!clientAccess(db, a, target, true)) denied();
    return;
  }
  if (op === "clientContainer") {
    if (!clientAccess(db, a, target, true)) denied();
    return;
  }
  if (op === "container") {
    if (!batchAccess(db, a, target, true)) denied();
    return;
  }
  opening(db, a, target, true);
}
function append(
  ctx,
  kind,
  payload,
  effective = ctx.effective,
  corrects = null,
) {
  const { db, o, a, id, recorded, reason } = ctx;
  const version = db
    .prepare(
      "UPDATE openings SET version=version+1 WHERE id=? RETURNING version",
    )
    .get(o.id).version;
  db.prepare(
    "INSERT INTO events(id,opening,version,kind,effective,recorded,actor,command,reason,corrects,payload) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
  ).run(
    uid("ev"),
    o.id,
    version,
    kind,
    effective,
    recorded,
    a,
    id,
    reason,
    corrects,
    JSON.stringify(payload),
  );
}
function eligibleOwner(db, o, id) {
  user(db, id);
  check(openingAccess(db, id, o, true), "負責人須先取得此職位的管理權限。");
}
// Each new seat needs a UUID, a persisted event entry and a projection
// record on this synchronous request. Existing and retired seats cost no
// new allocation, so large historical openings remain fully manageable.
export const seatBudget = Object.freeze({ operation: 5000, batch: 10000 });
function reserveSeats(ctx, added) {
  check(
    added <= seatBudget.operation,
    "每次最多新增 5,000 個席位。請分次調整目標。",
    422,
  );
  if (ctx.intakeBudget) {
    check(
      added <= ctx.intakeBudget.remaining,
      "每批最多新增 10,000 個席位。請分批提交其餘項目。",
      422,
    );
    ctx.intakeBudget.remaining -= added;
  }
}
function capacity(ctx, s, p) {
  const m = mode(p.mode);
  const seats = Object.values(s.seats);
  const fixed = m === "fixed";
  const target = fixed ? positive(p.target, true) : null;
  const active = seats.filter((x) => x.state !== "retired").length;
  const retire = p.retire || [];
  check(
    Array.isArray(retire) && new Set(retire).size === retire.length,
    "請逐一選擇撤銷的席位。",
    422,
  );
  const delta = fixed ? target - active : 0;
  check(
    retire.length ===
      (fixed
        ? Math.max(0, -delta)
        : seats.filter((x) => ["available", "held"].includes(x.state)).length),
    "請點選所有需要撤銷的空缺或暫緩席位。",
  );
  const added = Math.max(0, delta);
  reserveSeats(ctx, added);
  append(ctx, "capacity", {
    mode: m,
    target,
    retire,
    add: Array.from({ length: added }, () => uid("seat")),
  });
}
function intake(ctx, client, p) {
  const { db, a } = ctx;
  required(p.request, "接單編號");
  required(p.line, "項目編號");
  const lineHash = fingerprint(p);
  const key = [client, p.request, p.line];
  const prior = db
    .prepare("SELECT * FROM intake WHERE client=? AND request=? AND line=?")
    .get(...key);
  if (prior) {
    opening(db, a, prior.opening, true);
    check(
      prior.fingerprint === lineHash,
      "此接單項目已有記錄。請開啟原職位作修訂。",
    );
    return { id: prior.opening, outcome: "linked" };
  }
  authorizeContainer(db, a, client, p.batch || null);
  const title = required(p.title, "職位名稱"),
    ref = String(p.ref || "").trim();
  const matches = ref
    ? db
        .prepare("SELECT * FROM openings WHERE client=? AND ref=?")
        .all(client, ref)
        .filter((o) => openingAccess(db, a, o))
    : [];
  let id;
  if (p.link) {
    const o = opening(db, a, p.link, true);
    check(
      o.client === client && !!ref && o.ref === ref,
      "職位或客戶參考編號不相符。",
    );
    const s = project(history(db, o.id), ctx.effective);
    check(
      s.exists && s.batch === (p.batch || null),
      "請先在職位頁確認並調動批次。",
    );
    id = o.id;
  } else {
    check(
      !matches.length || p.createSeparate === true,
      "相同參考編號已有職位。請選擇連結或獨立建立。",
    );
    const m = mode(p.mode);
    const n = m === "fixed" ? positive(p.target) : null;
    const owner = required(p.owner, "負責人");
    user(db, owner);
    id = uid("op");
    const restricted = p.restricted === true;
    if (restricted)
      check(p.grantCreator === true, "請明確授予建立者此保密職位權限。");
    db.prepare(
      "INSERT INTO openings(id,client,title,ref,restricted,brief,nextAction,deadline) VALUES(?,?,?,?,?,?,?,?)",
    ).run(
      id,
      client,
      title,
      ref,
      +restricted,
      String(p.brief || ""),
      String(p.nextAction || ""),
      p.deadline ? day(p.deadline) : null,
    );
    if (restricted || !clientAccess(db, a, client, true))
      grant(db, a, "opening", id, "manage");
    ctx.o = opening(db, a, id, true);
    eligibleOwner(db, ctx.o, owner);
    append(ctx, "created", { mode: m, owner });
    if (p.batch) append(ctx, "membership", { batch: p.batch });
    if (m === "fixed")
      capacity(ctx, project(history(db, id), ctx.effective), {
        mode: m,
        target: n,
      });
    project(history(db, id));
  }
  db.prepare("INSERT INTO intake VALUES(?,?,?,?,?)").run(...key, lineHash, id);
  return { id, outcome: p.link ? "linked" : "created" };
}

function openingCommand(ctx, s, op, p) {
  const { db, o, a, effective } = ctx;
  switch (op) {
    case "revise": {
      const note = uid("brief");
      db.prepare("INSERT INTO reasons VALUES(?,?)").run(
        note,
        JSON.stringify({
          brief: String(p.brief || ""),
          nextAction: required(p.nextAction, "下一步"),
          deadline: p.deadline ? day(p.deadline) : null,
        }),
      );
      append(ctx, op, { note });
      break;
    }
    case "membership":
      authorizeContainer(db, a, o.client, s.batch);
      authorizeContainer(db, a, o.client, p.batch || null);
      check(s.batch !== (p.batch || null), "職位已在此分類。");
      append(ctx, op, { batch: p.batch || null });
      break;
    case "capacity":
      capacity(ctx, s, p);
      break;
    case "seat":
      check(
        ["hold", "release", "retire"].includes(p.action),
        "席位操作無效。",
        422,
      );
      append(ctx, op, { seat: p.seat, action: p.action });
      break;
    case "application": {
      let person = p.person;
      if (person) {
        const accessible = visible(db, a).some((x) =>
          db
            .prepare("SELECT 1 FROM applications WHERE opening=? AND person=?")
            .get(x.id, person),
        );
        if (
          !accessible &&
          !db
            .prepare("SELECT 1 FROM pool_profiles WHERE curator=? AND person=?")
            .get(a, person)
        )
          denied();
      } else {
        const name = required(p.name, "候選人姓名");
        person = uid("person");
        db.prepare("INSERT INTO people VALUES(?,?)").run(person, name);
        if (p.createProfile === true)
          db.prepare(
            "INSERT INTO pool_profiles(person,curator,headline,background) VALUES(?,?,'','')",
          ).run(person, a);
      }
      let app = db
        .prepare("SELECT id FROM applications WHERE opening=? AND person=?")
        .get(o.id, person);
      if (!app) {
        app = { id: uid("app") };
        db.prepare("INSERT INTO applications VALUES(?,?,?)").run(
          app.id,
          o.id,
          person,
        );
      }
      const number =
        Object.values(s.cycles).filter((c) => c.application === app.id).length +
        1;
      append(ctx, op, { cycle: uid("cycle"), application: app.id, number });
      break;
    }
    case "issue": {
      const revision =
        Object.values(s.offers).filter((x) => x.cycle === p.cycle).length + 1;
      const offer = uid("offer");
      if (p.terms)
        db.prepare("INSERT INTO terms VALUES(?,?)").run(
          offer,
          required(p.terms, "核准條款"),
        );
      append(ctx, op, {
        cycle: p.cycle,
        offer,
        revision,
        expires: day(p.expires),
        planned: day(p.planned),
      });
      break;
    }
    case "withdraw":
      append(ctx, op, { offer: p.offer });
      break;
    case "accept": {
      eligibleOwner(db, o, s.owner);
      const offer = ownRecord(s.offers, p.offer);
      check(
        offer?.state === "issued" && offer.expires >= localDay(ctx.recorded),
        "聘書不再有效。",
      );
      const seat =
        s.mode === "fixed"
          ? p.seat || available(s)[0]?.id
          : p.vacancy || uid("alloc");
      check(seat, "現時沒有可預留的席位。");
      const selected = ownRecord(s.seats, seat);
      if (p.vacancy)
        check(
          s.mode !== "fixed" && isReplacementVacancy(selected),
          "請選擇已釋出的空缺。",
        );
      append(ctx, op, {
        offer: p.offer,
        cycle: offer.cycle,
        seat,
        placement: uid("pl"),
        tasks: [uid("task"), uid("task")],
        replacement: !!selected?.releaseEvent,
        previous: selected?.lastPlacement || null,
        releaseEvent: selected?.releaseEvent || null,
      });
      break;
    }
    case "delay":
      append(ctx, op, { placement: p.placement, date: day(p.date) });
      break;
    case "confirm":
    case "fail":
    case "depart":
      append(ctx, op, { placement: p.placement });
      break;
    case "task": {
      const task = ownRecord(s.tasks, p.task);
      check(task, "找不到這項跟進。", 404);
      check(!task.done, "跟進已完成。");
      append(ctx, op, { task: p.task, date: p.date ? day(p.date) : null });
      break;
    }
    case "owner":
      eligibleOwner(db, o, p.owner);
      append(ctx, op, { owner: p.owner });
      break;
    case "status": {
      if (s.status === "closed" && p.status === "active" && s.mode !== "fixed")
        check(
          isReplacementVacancy(ownRecord(s.seats, p.vacancy)),
          "請選擇有安置釋出記錄的空缺。",
        );
      if (p.status === "archived" && p.keepTasks)
        for (const t of Object.values(s.tasks).filter((t) => !t.done))
          eligibleOwner(db, o, t.owner);
      if (p.status === "active")
        check(
          db.prepare("SELECT status FROM clients WHERE id=?").get(o.client)
            .status === "active",
          "客戶已結束或封存。",
        );
      if (p.status === "active" && s.batch)
        check(
          readBatch(db, s.batch)?.status === "active",
          "批次已完成或封存。",
        );
      append(ctx, op, {
        status: p.status,
        vacancy: p.vacancy || null,
        keepTasks: p.keepTasks === true,
      });
      break;
    }
    case "correct": {
      const old = history(db, o.id).find((e) => e.id === p.event);
      check(
        old && ["confirm", "depart", "seat"].includes(old.kind),
        "此事件不可更正日期。",
      );
      check(
        !history(db, o.id).some((e) => e.corrects === old.id),
        "此事件已有後續更正。",
      );
      append(ctx, old.kind, old.payload, effective, old.id);
      break;
    }
    default:
      throw new Problem(422, "不明操作。");
  }
}
function batchMembers(db, id, time) {
  const b = readBatch(db, id);
  return db
    .prepare("SELECT * FROM openings WHERE client=?")
    .all(b.client)
    .filter((o) => project(history(db, o.id), time).batch === id);
}
export function previewContainer(db, a, id, kind = "batch") {
  if (kind === "client") {
    if (!clientAccess(db, a, id, true)) denied();
    const members = db
      .prepare("SELECT * FROM openings WHERE client=? ORDER BY id")
      .all(id);
    if (members.some((o) => !openingAccess(db, a, o, true))) denied();
    return members.map((o) => ({
      id: o.id,
      title: o.title,
      version: o.version,
      status: project(history(db, o.id), now()).status,
    }));
  }
  if (!batchAccess(db, a, id, true)) denied();
  const t = now(),
    members = batchMembers(db, id, t);
  // A hidden sibling always produces the same generic denial as a missing grant.
  if (members.some((o) => !openingAccess(db, a, o, true))) denied();
  return members.map((o) => ({
    id: o.id,
    title: o.title,
    version: o.version,
    status: project(history(db, o.id), t).status,
  }));
}
function container(ctx, id, p, kind = "batch") {
  const { db, a, recorded } = ctx,
    b =
      kind === "batch"
        ? readBatch(db, id)
        : db.prepare("SELECT * FROM clients WHERE id=?").get(id);
  check(
    b.status === "active" ||
      (p.action === "archive" && b.status === "completed"),
    "此分類已完成或封存。",
  );
  check(p.version === b.version, "批次已更新。請重新預覽。");
  const items = previewContainer(db, a, id, kind);
  check(
    fingerprint(items.map(({ id, version }) => [id, version]).sort()) ===
      fingerprint(p.members),
    "職位或權限已更新。請重新預覽。",
  );
  check(
    ["pause", "complete", "archive"].includes(p.action),
    "批次操作無效。",
    422,
  );
  if (kind === "batch" && p.action !== "pause") {
    const future = db
      .prepare(
        "SELECT DISTINCT o.* FROM events e JOIN openings o ON o.id=e.opening WHERE o.client=? AND e.kind='membership' AND e.effective>? AND json_extract(e.payload,'$.batch')=?",
      )
      .all(b.client, recorded, id);
    if (future.some((o) => !openingAccess(db, a, o, true))) denied();
    check(!future.length, "請先處理已安排的批次調動。");
  }
  for (const item of items) {
    ctx.o = opening(db, a, item.id, true);
    const s = project(history(db, item.id), recorded);
    if (p.action === "pause" && s.status === "active")
      append(ctx, "status", { status: "paused" });
    if (p.action !== "pause")
      check(
        ["closed", "archived"].includes(s.status),
        "請先逐一處理並結束批次內的招聘。",
      );
    if (p.action === "archive" && s.status === "closed")
      openingCommand(ctx, s, "status", {
        status: "archived",
        keepTasks: p.keepTasks,
      });
    project(history(db, item.id));
  }
  db.prepare(
    "INSERT INTO container_events(container,action,actor,command,recorded,reason) VALUES(?,?,?,?,?,?)",
  ).run(id, p.action, a, ctx.id, recorded, ctx.reason);
  const table = kind === "client" ? "clients" : "batches";
  db.prepare(
    "UPDATE " + table + " SET status=?,version=version+1 WHERE id=?",
  ).run(
    p.action === "pause"
      ? "active"
      : p.action === "complete"
        ? "completed"
        : "archived",
    id,
  );
  return { id };
}
export function command(
  db,
  a,
  { id, op, target, payload: p = {}, version },
  options = {},
) {
  required(id, "操作編號");
  required(op, "操作");
  required(target, "目標");
  check(p && typeof p === "object" && !Array.isArray(p), "資料格式無效。", 422);
  return db
    .transaction(() => {
      author(db, a, op, target, p);
      const fp = fingerprint({ op, target, p, version: version ?? null });
      const old = db
        .prepare("SELECT * FROM receipts WHERE actor=? AND id=?")
        .get(a, id);
      if (old) {
        check(old.fingerprint === fp, "操作編號已被其他更改使用。");
        const result = JSON.parse(old.result);
        if (op === "intake") opening(db, a, result.id, true);
        if (op === "container" || op === "clientContainer")
          previewContainer(
            db,
            a,
            target,
            op === "container" ? "batch" : "client",
          );
        return result;
      }
      const recorded = options.clock?.() || now(),
        effective = p.effective ? instant(p.effective) : recorded;
      if (!["membership", "capacity", "seat"].includes(op))
        check(effective <= recorded, "此操作不能在未來生效。");
      const ctx = {
        db,
        a,
        id,
        recorded,
        effective,
        reason: op,
        intakeBudget: options.intakeBudget,
      };
      if (
        [
          "revise",
          "capacity",
          "seat",
          "correct",
          "status",
          "membership",
          "owner",
          "container",
          "clientContainer",
          "fail",
          "depart",
        ].includes(op)
      ) {
        const reason = required(p.reason, "原因");
        ctx.reason = uid("note");
        db.prepare("INSERT INTO reasons VALUES(?,?)").run(ctx.reason, reason);
      }
      let result;
      if (op === "claimTalent") {
        db.prepare(
          "INSERT INTO pool_profiles(person,curator,headline,background) VALUES(?,?,'','') ON CONFLICT(person) DO NOTHING",
        ).run(target, a);
        result = { id: target };
      } else if (op === "talent" || op === "editTalent") {
        const name = required(p.name, "人才姓名");
        const { headline = "", background = "" } = p;
        check(
          typeof headline === "string" &&
            headline.length <= 300 &&
            typeof background === "string" &&
            background.length <= 8000,
          "專業簡介上限為 300 字，履歷摘要上限為 8,000 字。",
          422,
        );
        const person = op === "talent" ? uid("person") : target;
        if (op === "talent") {
          db.prepare("INSERT INTO people(id,name) VALUES(?,?)").run(
            person,
            name,
          );
          db.prepare(
            "INSERT INTO pool_profiles(person,curator,headline,background) VALUES(?,?,?,?)",
          ).run(person, a, headline.trim(), background.trim());
        } else {
          const original = db
            .prepare("SELECT name FROM people WHERE id=?")
            .get(person).name;
          if (original !== name && !canRenameTalent(db, a, person)) denied();
          check(
            version === profileRevision(db, person),
            "人才檔案已有更新。請核對最新內容後再儲存。",
            409,
          );
          if (original !== name) {
            db.prepare("UPDATE people SET name=? WHERE id=?").run(name, person);
          }
          db.prepare(
            "UPDATE pool_profiles SET headline=?,background=? WHERE person=? AND curator=?",
          ).run(headline.trim(), background.trim(), person, a);
        }
        result = { id: person };
      } else if (op === "client") {
        const key = uid("cl");
        db.prepare(
          "INSERT INTO clients(id,name,ref,owner) VALUES(?,?,?,?)",
        ).run(key, required(p.name, "客戶名稱"), String(p.ref || ""), a);
        result = { id: key };
      } else if (op === "batch") {
        check(
          db.prepare("SELECT status FROM clients WHERE id=?").get(target)
            ?.status === "active",
          "客戶已結束或封存。",
        );
        const key = uid("batch");
        db.prepare(
          "INSERT INTO batches(id,client,name,ref,brief,owner,coordinator,deadline) VALUES(?,?,?,?,?,?,?,?)",
        ).run(
          key,
          target,
          required(p.name, "批次名稱"),
          String(p.ref || ""),
          String(p.brief || ""),
          a,
          String(p.coordinator || ""),
          p.deadline ? day(p.deadline) : null,
        );
        result = { id: key };
      } else if (op === "intake") result = intake(ctx, target, p);
      else if (op === "container" || op === "clientContainer")
        result = container(
          ctx,
          target,
          p,
          op === "container" ? "batch" : "client",
        );
      else {
        ctx.o = opening(db, a, target, true);
        check(
          ctx.o.version === version,
          "其他人已更新此職位。請核對最新資料後再提交。",
        );
        const events = history(db, target);
        const s = project(events, effective);
        if (["application", "issue", "accept"].includes(op)) {
          const current = project(events, recorded);
          check(current.status === "active", "職位現時未開放招聘。");
          if (op === "accept")
            check(
              ownRecord(current.offers, p.offer)?.state === "issued",
              "聘書已修訂或失效。",
            );
        }
        openingCommand(ctx, s, op, p);
        project(history(db, target)); // Includes scheduled transitions and invalidations after a correction.
        result = { id: target, version: ctx.o.version + 1 };
      }
      options.beforeCommit?.();
      db.prepare("INSERT INTO receipts VALUES(?,?,?,?,?,?)").run(
        a,
        id,
        op,
        target,
        fp,
        JSON.stringify(result),
      );
      return result;
    })
    .immediate();
}
export function intakeLines(db, a, client, request, lines, options = {}) {
  check(Array.isArray(lines) && lines.length, "請加入職位。", 422);
  // Even a link or an invalid row takes synchronous database or validation
  // work. Several requests can share the same intake and original line IDs.
  check(lines.length <= 250, "每次最多可提交 250 個職位項目。請分批提交。", 422);
  // A batch commits per line. Retries and links never reach capacity(),
  // so only work actually allocated by this request consumes its budget.
  const intakeBudget = { remaining: seatBudget.batch };
  return lines.map((line) => {
    try {
      check(
        line && typeof line === "object" && !Array.isArray(line),
        "接單項目格式無效。",
        422,
      );
      const payload = { ...line, request };
      const r = command(
        db,
        a,
        {
          id: uid("intake"),
          op: "intake",
          target: client,
          payload,
        },
        { ...options, intakeBudget },
      );
      return { line: line.line, ...r };
    } catch (e) {
      if (!(e instanceof Problem)) throw e;
      return {
        line: line?.line,
        outcome: e.status === 409 ? "conflict" : "invalid",
        message: e.message,
      };
    }
  });
}
