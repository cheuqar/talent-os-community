import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { intakeLines, seatBudget } from "../lib/commands.mjs";
import { followup } from "../lib/read.mjs";
import { actor, connect, login, uid } from "../lib/store.mjs";
import { apply, counts, empty, history, ownRecord } from "../lib/timeline.mjs";
import { setup } from "./support.mjs";

test("projection references require a local string key even after serialisation", () => {
  const records = empty();
  for (const key of ["seats", "cycles", "placements", "offers", "tasks"]) {
    assert.equal(Object.getPrototypeOf(records[key]), null);
  }
  const sample = { id: "weekly", done: false };
  const group = Object.create({ weekly: sample });
  const state = {
    ...JSON.parse(JSON.stringify(records)),
    exists: true,
    tasks: group,
  };
  const edit = { kind: "task", payload: { task: "weekly" } };
  assert.equal(ownRecord(group, "weekly"), undefined);
  assert.throws(() => apply(state, edit), { status: 409 });
  assert.equal(sample.done, false);
  group.weekly = { ...sample };
  assert.equal(ownRecord(group, ["weekly"]), undefined);
  apply(state, edit);
  assert.equal(group.weekly.done, true);
  assert.equal(sample.done, false);
});

test("an orphan follow-up stays in the ledger without changing another opening or blocking later edits", (t) => {
  const { db, add, place, state, version, submit, clock } = setup();
  t.after(() => db.close());
  const first = add(),
    second = add();
  place(first);
  place(second);
  const [other] = Object.keys(state(second).tasks);
  const before = version(first);
  assert.throws(() => followup(db, "lead", first, other), { status: 404 });
  assert.throws(() => submit("task", first, { task: other }), { status: 404 });
  assert.equal(version(first), before);

  // Simulate a historic reference to a follow-up missing from this opening.
  const id = uid("ev"),
    stamp = clock();
  db.prepare("UPDATE openings SET version=version+1 WHERE id=?").run(first);
  db.prepare(
    "INSERT INTO events(id,opening,version,kind,effective,recorded,actor,command,reason,payload) VALUES(?,?,?,'task',?,?,'lead','historic-edit','task',?)",
  ).run(
    id,
    first,
    before + 1,
    stamp,
    stamp,
    JSON.stringify({ task: other, date: null }),
  );
  const preserved = history(db, first).at(-1);
  assert.equal(preserved.id, id);
  const [local] = Object.keys(state(first).tasks);
  assert.equal(followup(db, "lead", first, local).done, false);
  submit("task", first, { task: local });
  assert.equal(followup(db, "lead", first, local).done, true);
  assert.equal(followup(db, "lead", second, other).done, false);
  assert.deepEqual(
    history(db, first).find((event) => event.id === id),
    preserved,
  );
});

test("seat budgets bound each synchronous allocation while preserving large openings and intake retries", (t) => {
  const { db, add, client, submit, state, version, clock } = setup();
  t.after(() => db.close());
  const n = seatBudget.operation;
  const emptyLines = Array.from({ length: 250 }, () => null);
  assert.throws(() => intakeLines(db, "lead", client, "Large request", [...emptyLines, null]), { status: 422 });
  assert.equal(intakeLines(db, "lead", client, "Large request", emptyLines).length, 250);
  assert.throws(() => add("fixed", n + 1), { status: 422 });
  assert.equal(db.prepare("SELECT count(*) FROM openings").pluck().get(), 0);
  const lines = [n, seatBudget.batch - n, 1].map((target, i) => ({
    line: String(i + 1),
    target,
    mode: "fixed",
    title: "Seasonal staff",
    owner: "lead",
  }));
  const intake = () =>
    intakeLines(db, "lead", client, "Season", lines, { clock });
  const initial = intake();
  assert.deepEqual(
    initial.map((line) => line.outcome),
    ["created", "created", "invalid"],
  );
  assert.match(initial[2].message, /10,000/);
  const repeated = intake();
  assert.deepEqual(
    repeated.map((line) => line.outcome),
    ["linked", "linked", "created"],
  );
  const opening = initial[0].id;
  const change = (target, retire = []) =>
    submit("capacity", opening, {
      mode: "fixed",
      target,
      retire,
      reason: "Revised plan",
    });
  const prior = version(opening);
  assert.throws(() => change(n + n + 1), { status: 422 });
  assert.equal(version(opening), prior);
  change(n + 2);
  const large = state(opening);
  assert.equal(counts(large).target, n + 2);
  change(n + 1, [Object.keys(large.seats)[0]]);
  assert.equal(counts(state(opening)).target, n + 1);
});

test("session scope survives reconnects and excludes restored copies, including after a fresh login", (t) => {
  const cwd = mkdtempSync(path.join(tmpdir(), "talent-workspace-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const file = (name) => path.join(cwd, "data", name, "portfolio.sqlite");
  for (const name of ["source", "restored"])
    mkdirSync(path.dirname(file(name)), { recursive: true });
  const initial = setup(file("source"));
  const opening = initial.add();
  const token = login(initial.db, "lead", "fictional-password");
  const snapshot = initial.db.serialize();
  initial.db.close();
  writeFileSync(file("restored"), snapshot);
  const source = connect(file("source"));
  assert.equal(actor(source, token), "lead");
  const copy = connect(file("restored"));
  assert.equal(copy.prepare("SELECT count(*) FROM sessions").pluck().get(), 1);
  assert.throws(() => actor(copy, token), { status: 401 });
  const fresh = login(copy, "lead", "fictional-password");
  assert.equal(actor(copy, fresh), "lead");
  assert.throws(() => actor(source, fresh), { status: 401 });
  copy.close();
  const cli = fileURLToPath(
    new URL("../scripts/workspace.mjs", import.meta.url),
  );
  const prepare = (...args) =>
    spawnSync(process.execPath, [cli, "prepare-restore", ...args], {
      cwd,
      encoding: "utf8",
      env: { ...process.env, TALENT_WORKSPACE: "source" },
    });
  assert.equal(prepare().status, 1);
  assert.equal(prepare("missing").status, 1);
  assert.equal(existsSync(path.dirname(file("missing"))), false);
  const outcome = prepare("restored");
  assert.equal(outcome.status, 0, outcome.stderr);
  assert.match(outcome.stdout, /Removed 2 saved sessions/);
  assert.equal(actor(source, token), "lead");
  source.close();
  const restored = connect(file("restored"));
  assert.throws(() => actor(restored, fresh), { status: 401 });
  assert.deepEqual(
    history(restored, opening).map((e) => e.kind),
    ["created", "capacity"],
  );
  const postRestore = login(restored, "lead", "fictional-password");
  assert.equal(actor(restored, postRestore), "lead");
  restored.close();

  // Restoring a snapshot over the same file can retain its physical identity.
  writeFileSync(file("source"), snapshot);
  const sameName = prepare("source");
  assert.equal(sameName.status, 0, sameName.stderr);
  const original = connect(file("source"));
  assert.throws(() => actor(original, token), { status: 401 });
  assert.equal(
    original.prepare("SELECT count(*) FROM sessions").pluck().get(),
    0,
  );
  assert.deepEqual(
    history(original, opening).map((e) => e.kind),
    ["created", "capacity"],
  );
  original.close();
});
