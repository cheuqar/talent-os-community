import test from "node:test";
import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setup } from "./support.mjs";
import { connect, uid } from "../lib/store.mjs";
import { grant } from "../lib/scope.mjs";
import { seedDemo } from "../lib/fixture.mjs";
import { command, intakeLines, previewContainer } from "../lib/commands.mjs";
import { detail, portfolio, report, work, catalog } from "../lib/read.mjs";
import { history, project, counts } from "../lib/timeline.mjs";

test("North Pier portfolio, scoped search, counts, adjacent hidden records and direct access", () => {
  const db = connect(":memory:"),
    { client, batch, openings } = seedDemo(db);
  const full = portfolio(db, "lead"),
    group = portfolio(db, "lead", { batch }),
    sales = portfolio(db, "sales");
  assert.deepEqual([full.groups, full.total, full.totals.target], [2, 4, 13]);
  assert.deepEqual(
    [
      group.totals.target,
      group.totals.filled,
      group.totals.reserved,
      group.totals.available,
      group.totals.held,
    ],
    [12, 4, 3, 5, 0],
  );
  assert.deepEqual(
    [
      sales.total,
      sales.totals.target,
      sales.totals.filled,
      sales.totals.reserved,
      sales.totals.available,
    ],
    [1, 8, 3, 2, 3],
  );
  const args = {
    op: "intake",
    target: client,
    id: "hidden",
    payload: {
      line: "5",
      request: "hidden",
      title: "Hidden sibling",
      batch,
      mode: "fixed",
      target: 8,
      restricted: true,
      grantCreator: true,
      owner: "lead",
    },
  };
  command(db, "lead", args);
  assert.deepEqual(sales, portfolio(db, "sales"));
  assert.equal(portfolio(db, "sales", { q: "Hidden" }).total, 0);
  assert.throws(() => detail(db, "sales", openings[0]), /權限/);
  assert.throws(
    () =>
      command(db, "audit", {
        op: "status",
        target: openings[0],
        id: "deny",
        payload: {},
      }),
    /權限/,
  );
  db.prepare(
    "DELETE FROM grants WHERE actor='sales' AND kind IN ('batch','client')",
  ).run();
  const v = detail(db, "sales", openings[1]);
  assert.equal(v.client, null);
  assert.equal(v.batch, null);
  assert.ok(!JSON.stringify(v).includes(batch));
  assert.ok(!JSON.stringify(v).includes(client));
  db.close();
});

test("partial and replayed intake, stable ID, same-client move, exact effective boundary and future balance", () => {
  const { db, client, batch, submit, clock } = setup();
  const lines = [1, 2, 3].map((i) => ({
    line: String(i),
    title: "Engineer",
    mode: "fixed",
    target: i === 3 ? 0 : 1,
    owner: "lead",
    ref: "R" + i,
  }));
  let result = intakeLines(db, "lead", client, "REQ", lines, { clock });
  assert.deepEqual(
    result.map((x) => x.outcome),
    ["created", "created", "invalid"],
  );
  const ids = result.map((x) => x.id);
  lines[2].target = 2;
  result = intakeLines(db, "lead", client, "REQ", lines, { clock });
  assert.deepEqual(
    result.slice(0, 2).map((x) => x.id),
    ids.slice(0, 2),
  );
  assert.equal(db.prepare("SELECT count(*) n FROM openings").get().n, 3);
  const o = ids[0],
    future = "2090-01-01T00:00:00.000Z";
  submit("membership", o, { batch, effective: future, reason: "New wave" });
  assert.equal(project(history(db, o), "2089-12-31T23:59:59.999Z").batch, null);
  assert.equal(project(history(db, o), future).batch, batch);
  const c2 = submit("client", "workspace", { name: "Other" }).id,
    b2 = submit("batch", c2, { name: "Wave" }).id;
  assert.throws(
    () => submit("membership", o, { batch: b2, reason: "Wrong client" }),
    /權限/,
  );
  assert.equal(project(history(db, o)).batch, batch);
  lines[0].target = 2;
  assert.equal(
    intakeLines(db, "lead", client, "REQ", [lines[0]], { clock })[0].outcome,
    "conflict",
  );
  assert.throws(
    () => submit("intake", client, { ...lines[1], line: "4", request: "REQ" }),
    /相同參考/,
  );
  assert.equal(
    submit("intake", client, {
      ...lines[1],
      line: "4",
      request: "REQ",
      link: ids[1],
    }).id,
    ids[1],
  );
  db.close();
});

test("fixed, unknown and rolling totals and reconciliation keep seat identities", () => {
  const { db, submit, add, place, state } = setup();
  const fixed = add("fixed", 2),
    unknown = add("unknown"),
    rolling = add("rolling");
  const pending = place(unknown),
    p = place(rolling);
  submit("confirm", rolling, { placement: p });
  const totals = portfolio(db, "lead").totals;
  assert.deepEqual(
    [
      totals.target,
      totals.unknown,
      totals.rolling,
      totals.observedFilled,
      totals.observedReserved,
    ],
    [2, 1, 1, 1, 1],
  );
  const original = state(unknown).placements[pending].seat;
  assert.throws(() =>
    submit("capacity", unknown, {
      mode: "fixed",
      target: 0,
      reason: "Invalid",
    }),
  );
  submit("capacity", unknown, { mode: "fixed", target: 2, reason: "Approved" });
  assert.equal(state(unknown).placements[pending].seat, original);
  const seat = Object.keys(state(fixed).seats)[0];
  submit("seat", fixed, { seat, action: "hold", reason: "Freeze" });
  assert.equal(counts(state(fixed)).held, 1);
  const seats = Object.keys(state(fixed).seats);
  submit("capacity", fixed, {
    mode: "rolling",
    retire: seats,
    reason: "Resolve vacancies",
  });
  assert.equal(counts(state(fixed)).target, null);
  submit("capacity", fixed, {
    mode: "fixed",
    target: 1,
    reason: "New authorisation",
  });
  submit("seat", fixed, {
    seat: Object.values(state(fixed).seats).find((x) => x.state === "available")
      .id,
    action: "retire",
    reason: "No vacancies",
  });
  assert.equal(counts(state(fixed)).target, 0);
  db.close();
});

test("two simultaneous independent connections, authorized replay, changed payload and atomic rollback", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "talent-race-")),
    file = join(dir, "race.sqlite");
  const { db, add, offer, state, version } = setup(file);
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const o = add(),
    offers = [offer(o, "A"), offer(o, "B")];
  grant(db, "second", "opening", o, "manage");
  const packets = offers.map((offer, i) => ({
    file,
    actor: i ? "second" : "lead",
    command: {
      op: "accept",
      target: o,
      id: "race-" + i,
      version: version(o),
      payload: { offer },
    },
  }));
  assert.throws(
    () =>
      command(db, "lead", packets[0].command, {
        beforeCommit: () => {
          throw Error("rollback");
        },
      }),
    /rollback/,
  );
  assert.equal(Object.keys(state(o).placements).length, 0);
  assert.equal(Object.keys(state(o).tasks).length, 0);
  const workers = packets.map(
    (data) =>
      new Worker(new URL("./contender.mjs", import.meta.url), {
        workerData: data,
      }),
  );
  await Promise.all(workers.map((w) => once(w, "message")));
  const results = await Promise.all(
    workers.map(async (w) => {
      const p = once(w, "message");
      w.postMessage("go");
      return (await p)[0];
    }),
  );
  assert.equal(results.filter((x) => x.ok).length, 1);
  assert.equal(results.find((x) => !x.ok).status, 409);
  const winner = results.findIndex((x) => x.ok),
    { actor, command: cmd } = packets[winner];
  assert.deepEqual(command(db, actor, cmd), results[winner].result);
  assert.throws(
    () =>
      command(db, actor, {
        ...cmd,
        payload: { ...cmd.payload, seat: "different" },
      }),
    /編號/,
  );
  const s = state(o);
  assert.equal(counts(s).reserved, 1);
  assert.equal(Object.keys(s.placements).length, 1);
  assert.equal(Object.keys(s.tasks).length, 2);
  assert.equal(
    Object.values(s.offers).filter((x) => x.state === "issued").length,
    1,
  );
  db.prepare("UPDATE users SET enabled=0 WHERE id=?").run(actor);
  assert.throws(() => command(db, actor, cmd), /權限/);
});

test("departure, replacement, correction and membership use effective and knowledge cutoffs", () => {
  const { db, batch, submit, add, place, state, setTime } = setup();
  const o = add("fixed", 2, { batch });
  const first = place(o),
    second = place(o);
  setTime("2026-10-06T08:00:00Z");
  submit("confirm", o, { placement: first });
  submit("confirm", o, { placement: second });
  submit("depart", o, { placement: first, reason: "Departure" });
  assert.deepEqual([counts(state(o)).filled, counts(state(o)).held], [1, 1]);
  const released = state(o).placements[first].seat;
  submit("seat", o, { seat: released, action: "release", reason: "Replace" });
  const third = place(o);
  submit("confirm", o, { placement: third });
  assert.equal(state(o).placements[third].previous, first);
  const reportQ = { from: "2026-10-01", until: "2026-11-01", batch };
  assert.equal(report(db, "lead", reportQ).starts.length, 3);
  assert.equal(counts(state(o)).filled, 2);
  const event = history(db, o).find(
    (e) => e.kind === "confirm" && e.payload.placement === second,
  );
  const prior = history(db, o).at(-1).recorded;
  setTime("2026-10-11T08:00:00Z");
  submit("membership", o, {
    batch: null,
    reason: "Separate search",
    effective: "2026-10-09T08:00:00Z",
  });
  submit("correct", o, {
    event: event.id,
    effective: "2026-10-10T08:00:00Z",
    reason: "Actual first day",
  });
  assert.equal(report(db, "lead", reportQ).starts.length, 2);
  assert.equal(report(db, "lead", reportQ).rows.length, 0);
  const before = report(db, "lead", { ...reportQ, known: prior });
  assert.equal(before.starts.length, 3);
  assert.equal(before.totals.filled, 2);
  assert.throws(
    () =>
      db
        .prepare("UPDATE events SET actor=? WHERE id=?")
        .run("second", event.id),
    /immutable/,
  );
  assert.throws(
    () => db.prepare("DELETE FROM events WHERE id=?").run(event.id),
    /immutable/,
  );
  db.close();
});

test("pause, delay, completed versus fixed follow-ups, failed cycle, closure, ownership and archive", () => {
  const { db, client, batch, add, place, submit, state } = setup(),
    o = add("fixed", 1, { batch });
  const p = place(o);
  submit("status", o, { status: "paused", reason: "Review" });
  assert.throws(
    () => submit("application", o, { name: "Late applicant" }),
    /開放招聘/,
  );
  const tasks = Object.values(state(o).tasks);
  submit("task", o, { task: tasks[0].id });
  submit("task", o, { task: tasks[1].id, date: "2026-12-19" });
  submit("delay", o, { placement: p, date: "2026-12-03" });
  assert.equal(state(o).tasks[tasks[0].id].due, "2026-12-03");
  assert.equal(state(o).tasks[tasks[1].id].due, "2026-12-19");
  submit("fail", o, { placement: p, reason: "No start" });
  submit("status", o, { status: "active", reason: "Continue" });
  const person = db
    .prepare("SELECT person FROM applications WHERE opening=?")
    .get(o).person;
  submit("application", o, { person });
  assert.equal(Object.keys(state(o).cycles).length, 2);
  assert.equal(counts(state(o)).available, 1);
  const p2 = place(o);
  submit("status", o, { status: "paused", reason: "Pause" });
  submit("confirm", o, { placement: p2 });
  grant(db, "second", "opening", o, "manage");
  submit("owner", o, { owner: "second", reason: "Cover" });
  submit("status", o, { status: "closed", reason: "Completed recruitment" });
  assert.throws(
    () => submit("status", o, { status: "archived", reason: "Archive" }),
    /跟進/,
  );
  submit("status", o, {
    status: "archived",
    reason: "Assigned",
    keepTasks: true,
  });
  assert.ok(work(db, "second").every((t) => t.owner === "second"));
  assert.equal(portfolio(db, "second").total, 0);
  const hidden = add("fixed", 1, {
    batch,
    restricted: true,
    grantCreator: true,
  });
  grant(db, "second", "batch", batch, "manage");
  assert.throws(() => previewContainer(db, "second", batch), /權限/);
  assert.throws(
    () =>
      submit(
        "container",
        batch,
        { action: "complete", version: 1, members: [], reason: "Close" },
        "second",
      ),
    /權限/,
  );
  assert.equal(state(hidden).status, "active");
  assert.equal(db.pragma("integrity_check", { simple: true }), "ok");
  assert.deepEqual(db.pragma("foreign_key_check"), []);
  db.close();
});

test("successful container closure, retained follow-ups and explicit intake revision", () => {
  const { db, client, batch, submit, add, place, state, version, clock } =
    setup();
  const o = add("fixed", 1, { batch }),
    p = place(o);
  submit("confirm", o, { placement: p });
  const before = history(db, o).at(-1).recorded;
  submit("revise", o, {
    nextAction: "Follow up with manager",
    brief: "Revised brief",
    reason: "Updated mandate",
  });
  assert.equal(detail(db, "lead", o).nextAction, "Follow up with manager");
  assert.equal(portfolio(db, "lead", { known: before }).rows[0].nextAction, "");
  submit("status", o, { status: "closed", reason: "Filled" });
  const members = () =>
    previewContainer(db, "lead", batch)
      .map((x) => [x.id, x.version])
      .sort();
  submit("container", batch, {
    action: "complete",
    version: 1,
    members: members(),
    reason: "All closed",
  });
  assert.throws(
    () =>
      submit("container", batch, {
        action: "archive",
        version: 2,
        members: members(),
        reason: "Incomplete disposition",
      }),
    /跟進/,
  );
  submit("container", batch, {
    action: "archive",
    keepTasks: true,
    version: 2,
    members: members(),
    reason: "Keep follow-up assigned",
  });
  assert.equal(state(o).status, "archived");
  assert.equal(work(db, "lead").length, 2);
  const cm = previewContainer(db, "lead", client, "client")
    .map((x) => [x.id, x.version])
    .sort();
  submit("clientContainer", client, {
    action: "archive",
    keepTasks: true,
    version: 1,
    members: cm,
    reason: "Close account",
  });
  assert.throws(
    () => submit("batch", client, { name: "Invalid extension" }),
    /封存/,
  );
  db.close();
});

test("approved revision, expiry and future holds guard acceptance; incomplete relative tasks follow the actual start", () => {
  const { db, add, offer, submit, state, setTime, version } = setup();
  const o = add("fixed", 1),
    old = offer(o),
    cycle = state(o).offers[old].cycle;
  submit("issue", o, { cycle, expires: "2026-10-02", planned: "2026-12-01" });
  assert.throws(() => submit("accept", o, { offer: old }), /聘書/);
  setTime("2026-10-03T00:00Z");
  assert.throws(
    () => submit("accept", o, { offer: Object.keys(state(o).offers).at(-1) }),
    /聘書/,
  );
  submit("issue", o, { cycle, expires: "2026-12-31", planned: "2026-12-01" });
  const accept = Object.keys(state(o).offers).at(-1);
  submit("accept", o, { offer: accept });
  const p = Object.keys(state(o).placements)[0];
  submit("delay", o, { placement: p, date: "2026-12-03" });
  assert.deepEqual(
    Object.values(state(o).tasks).map((t) => t.due),
    ["2026-12-05", "2026-12-10"],
  );
  setTime("2026-12-04T00:00Z");
  submit("confirm", o, { placement: p });
  assert.deepEqual(
    Object.values(state(o).tasks).map((t) => t.due),
    ["2026-12-06", "2026-12-11"],
  );
  const second = add(),
    seat = Object.keys(state(second).seats)[0],
    candidateOffer = offer(second);
  submit("seat", second, {
    seat,
    action: "hold",
    reason: "Scheduled hold",
    effective: "2026-12-20T00:00:00Z",
  });
  assert.equal(
    counts(project(history(db, second), "2026-12-19T23:59:59.999Z")).available,
    1,
  );
  assert.equal(counts(state(second)).held, 1);
  const v = version(second);
  assert.throws(
    () => submit("accept", second, { offer: candidateOffer }),
    /席位狀態/,
  );
  assert.equal(version(second), v);
  assert.equal(Object.keys(state(second).placements).length, 0);
  db.close();
});
