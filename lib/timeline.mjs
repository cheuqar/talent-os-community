import { requireThat as check, day, localDay } from "./store.mjs";

export const levels = ["fixed", "unknown", "rolling"];
const validId = (id) => typeof id === "string" && id.length > 0;
// A projection may have passed through JSON, which restores normal object
// prototypes. An event always refers to a record the projection owns.
export function ownRecord(records, id) {
  return validId(id) && Object.hasOwn(records, id) ? records[id] : undefined;
}
const unused = (records, id) => validId(id) && !Object.hasOwn(records, id);
export function empty() {
  return {
    exists: false,
    batch: null,
    mode: null,
    status: null,
    owner: null,
    seats: Object.create(null),
    cycles: Object.create(null),
    offers: Object.create(null),
    placements: Object.create(null),
    tasks: Object.create(null),
  };
}
export const liveOffers = (s) =>
  Object.values(s.offers).filter((x) => x.state === "issued");
export const available = (s) =>
  Object.values(s.seats).filter((x) => x.state === "available");
export function counts(s) {
  const out = { available: 0, held: 0, reserved: 0, filled: 0 };
  for (const x of Object.values(s.seats))
    if (validId(x.state) && Object.hasOwn(out, x.state)) out[x.state]++;
  return {
    ...out,
    target:
      s.mode === "fixed" ? Object.values(out).reduce((a, b) => a + b, 0) : null,
  };
}
function due(date, offset) {
  const d = new Date(day(date) + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}
function schedule(s, placement, date) {
  Object.values(s.tasks)
    .filter((t) => t.placement === placement && !t.done && t.offset !== null)
    .forEach((t) => {
      t.due = due(date, t.offset);
    });
}
export function apply(s, e) {
  const p = e.payload;
  const seat = ownRecord(s.seats, p.seat),
    cycle = ownRecord(s.cycles, p.cycle),
    offer = ownRecord(s.offers, p.offer),
    placement = ownRecord(s.placements, p.placement);
  if (e.kind !== "created") check(s.exists, "生效時間早於職位建立時間。");
  switch (e.kind) {
    case "created":
      check(!s.exists, "職位已存在。");
      Object.assign(s, {
        exists: true,
        mode: p.mode,
        status: "active",
        owner: p.owner,
      });
      break;
    case "revise":
      s.briefRevision = p.note;
      break;
    case "membership":
      s.batch = p.batch;
      break;
    case "capacity": {
      check(levels.includes(p.mode), "目標類別無效。");
      const remove = p.retire.map((id) => ownRecord(s.seats, id));
      for (const x of remove) {
        check(
          x && ["available", "held"].includes(x.state),
          "已預留或在職席位不能撤銷。",
        );
        x.state = "retired";
        x.vacancyWithdrawn = true;
      }
      for (const id of p.add) {
        check(unused(s.seats, id), "席位已存在。");
        s.seats[id] = { id, state: "available", lastPlacement: null };
      }
      s.mode = p.mode;
      check(
        s.mode === "fixed" ||
          !Object.values(s.seats).some((x) =>
            ["held", "available"].includes(x.state),
          ),
        "請先處理所有空缺及暫緩席位。",
      );
      if (s.mode === "fixed")
        check(counts(s).target === p.target, "職位目標與當日席位不一致。");
      break;
    }
    case "seat": {
      check(
        ["hold", "release", "retire"].includes(p.action),
        "席位狀態已改變。",
      );
      const from = { hold: "available", release: "held", retire: null }[
        p.action
      ];
      check(
        s.mode === "fixed" &&
          seat &&
          (from
            ? seat.state === from
            : ["held", "available"].includes(seat.state)),
        "席位狀態已改變。",
      );
      if (p.action === "retire") seat.vacancyWithdrawn = true;
      seat.state = { hold: "held", release: "available", retire: "retired" }[
        p.action
      ];
      break;
    }
    case "application": {
      check(
        s.status === "active" &&
          !Object.values(s.cycles).some(
            (c) => c.application === p.application && c.active,
          ),
        "已有進行中的申請，或職位暫停招聘。",
      );
      const previous = Object.values(s.cycles).filter(
        (c) => c.application === p.application,
      );
      check(
        p.number === previous.length + 1 && unused(s.cycles, p.cycle),
        "申請輪次不一致。",
      );
      s.cycles[p.cycle] = {
        id: p.cycle,
        application: p.application,
        number: p.number,
        active: true,
      };
      break;
    }
    case "issue": {
      check(s.status === "active" && cycle?.active, "請先啟用職位及申請。");
      check(
        !Object.values(s.placements).some((x) => x.cycle === p.cycle),
        "此輪申請已有安置。",
      );
      const previous = Object.values(s.offers).filter(
        (o) => o.cycle === p.cycle,
      );
      check(
        p.revision === previous.length + 1 && unused(s.offers, p.offer),
        "聘書版本不一致。",
      );
      previous
        .filter((o) => o.state === "issued")
        .forEach((o) => {
          o.state = "superseded";
        });
      check(p.expires >= localDay(e.effective), "聘書已過期。");
      s.offers[p.offer] = {
        id: p.offer,
        cycle: p.cycle,
        revision: p.revision,
        expires: p.expires,
        planned: p.planned,
        approvedBy: e.actor,
        state: "issued",
      };
      break;
    }
    case "withdraw":
      check(offer?.state === "issued", "聘書現時不可撤回。");
      offer.state = "withdrawn";
      break;
    case "accept": {
      check(
        s.status === "active" &&
          offer?.state === "issued" &&
          cycle?.active &&
          offer.cycle === p.cycle &&
          offer.expires >= localDay(e.effective),
        "聘書已失效或職位暫停招聘。",
      );
      check(
        !Object.values(s.placements).some((x) => x.cycle === p.cycle),
        "此輪申請已接受聘書。",
      );
      check(
        unused(s.placements, p.placement) &&
          Array.isArray(p.tasks) &&
          p.tasks.length === 2 &&
          p.tasks[0] !== p.tasks[1] &&
          p.tasks.every((id) => unused(s.tasks, id)),
        "安置狀態已變更。",
      );
      if (s.mode !== "fixed" && unused(s.seats, p.seat))
        s.seats[p.seat] = {
          id: p.seat,
          state: "available",
          lastPlacement: null,
        };
      const x = ownRecord(s.seats, p.seat);
      check(
        x?.state === "available" ||
          (s.mode !== "fixed" && p.replacement && x?.state === "retired"),
        "最後一個席位已被預留。",
      );
      if (Object.hasOwn(p, "previous")) {
        check(
          (x.lastPlacement || null) === p.previous &&
            (x.releaseEvent || null) === p.releaseEvent,
          "替補安置與釋出記錄不一致。",
        );
      }
      x.state = "reserved";
      x.releaseEvent = null;
      offer.state = "accepted";
      s.placements[p.placement] = {
        id: p.placement,
        cycle: p.cycle,
        seat: p.seat,
        previous: x.lastPlacement,
        releaseEvent: p.releaseEvent || null,
        owner: s.owner,
        state: "pending",
        planned: offer.planned,
        actual: null,
      };
      x.lastPlacement = p.placement;
      for (const [i, party] of ["candidate", "client"].entries()) {
        const id = p.tasks[i],
          offset = i === 0 ? 2 : 7;
        s.tasks[id] = {
          id,
          party,
          placement: p.placement,
          offset,
          owner: s.owner,
          done: false,
          due: due(offer.planned, offset),
        };
      }
      break;
    }
    case "delay":
    case "confirm":
    case "fail":
    case "depart": {
      check(
        placement &&
          placement.state === (e.kind === "depart" ? "filled" : "pending"),
        "安置狀態已變更。",
      );
      const x = ownRecord(s.seats, placement.seat);
      check(x?.lastPlacement === placement.id, "席位已由其他人佔用。");
      if (e.kind === "delay") {
        check(p.date >= placement.planned, "延後日期須在原定日期或之後。");
        placement.planned = p.date;
        schedule(s, placement.id, p.date);
        break;
      }
      if (e.kind === "confirm") {
        placement.actual = localDay(e.effective);
        placement.state = "filled";
        x.state = "filled";
        schedule(s, placement.id, placement.actual);
        break;
      }
      placement.state = e.kind === "fail" ? "failed" : "departed";
      placement.ended = localDay(e.effective);
      x.releaseEvent = e.origin || e.id;
      x.vacancyWithdrawn = false;
      x.state =
        s.mode === "fixed"
          ? e.kind === "fail"
            ? "available"
            : "held"
          : "retired";
      const assigned = ownRecord(s.cycles, placement.cycle);
      check(assigned, "申請輪次不一致。");
      assigned.active = false;
      break;
    }
    case "task": {
      const t = ownRecord(s.tasks, p.task);
      check(t && !t.done, "跟進已完成。");
      if (p.date) {
        t.offset = null;
        t.due = p.date;
      } else t.done = true;
      break;
    }
    case "owner":
      s.owner = p.owner;
      Object.values(s.placements)
        .filter((x) => ["pending", "filled"].includes(x.state))
        .forEach((x) => {
          x.owner = p.owner;
        });
      Object.values(s.tasks)
        .filter((x) => !x.done)
        .forEach((x) => {
          x.owner = p.owner;
        });
      break;
    case "status": {
      const allowed = {
        active: ["paused", "closed"],
        paused: ["active", "closed"],
        closed: ["active", "archived"],
        archived: [],
      };
      check(
        ownRecord(allowed, s.status)?.includes(p.status),
        "職位狀態不允許此操作。",
      );
      if (p.status === "closed") {
        check(
          !liveOffers(s).length &&
            !Object.values(s.placements).some((x) => x.state === "pending"),
          "請先處理未回覆的聘書和待入職安置。",
        );
        Object.values(s.cycles)
          .filter(
            (c) => !Object.values(s.placements).some((x) => x.cycle === c.id),
          )
          .forEach((c) => {
            c.active = false;
          });
      }
      if (s.status === "closed" && p.status === "active")
        check(
          s.mode === "fixed"
            ? available(s).some((x) => x.id === p.vacancy)
            : ownRecord(s.seats, p.vacancy)?.state === "retired",
          "請指明可重開招聘的空缺。",
        );
      if (
        p.status === "archived" &&
        Object.values(s.tasks).some((t) => !t.done)
      )
        check(p.keepTasks, "請確認尚待完成的跟進及負責人。");
      s.status = p.status;
      break;
    }
    default:
      throw new Error("Unknown event " + e.kind);
  }
}
export function history(db, opening, known = "9999") {
  return db
    .prepare(
      "SELECT * FROM events WHERE opening=? AND recorded<=? ORDER BY effective,seq",
    )
    .all(opening, known)
    .map((e) => ({ ...e, payload: JSON.parse(e.payload) }));
}
export function project(events, asOf = "9999", throughSequence = Infinity) {
  const superseded = new Set(events.map((e) => e.corrects).filter(Boolean));
  const s = empty();
  const origins = new Map();
  for (const e of events
    .filter((e) => e.corrects)
    .sort((a, b) => a.seq - b.seq))
    origins.set(e.id, origins.get(e.corrects) || e.corrects);
  for (const e of events)
    if (
      (e.effective < asOf ||
        (e.effective === asOf && e.seq <= throughSequence)) &&
      !superseded.has(e.id)
    ) {
      // Older ledgers may contain an orphan follow-up edit. Preserve the
      // immutable entry but never apply it to a record outside this opening.
      // New edits must resolve a live follow-up before they are appended.
      if (e.kind === "task" && !ownRecord(s.tasks, e.payload?.task)) continue;
      apply(s, e.corrects ? { ...e, origin: origins.get(e.id) } : e);
    }
  return s;
}

export function isReplacementVacancy(seat) {
  return (
    seat?.state === "retired" &&
    !seat.vacancyWithdrawn &&
    !!seat.lastPlacement &&
    !!seat.releaseEvent
  );
}
