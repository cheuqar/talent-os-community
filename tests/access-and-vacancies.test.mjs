import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { setup } from "./support.mjs";
import { grant } from "../lib/scope.mjs";
import { detail, work } from "../lib/read.mjs";
import { intakeLines } from "../lib/commands.mjs";
import { history } from "../lib/timeline.mjs";

test("CLI protects actionable work through revocation, downgrade, handover and archive", (t) => {
  mkdirSync("data", { recursive: true });
  const dir = mkdtempSync(path.resolve("data/access-check-"));
  const { db, add, client, place, submit, state } = setup(
    path.join(dir, "portfolio.sqlite"),
  );
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const cli = (...args) =>
    spawnSync(process.execPath, ["scripts/workspace.mjs", ...args], {
      env: { ...process.env, TALENT_WORKSPACE: path.basename(dir) },
      encoding: "utf8",
    });
  const restricted = add("fixed", 1, { restricted: true, grantCreator: true }),
    p = place(restricted);
  assert.equal(cli("grant", "second", "client", client, "label").status, 0);
  assert.equal(
    cli("grant", "second", "opening", restricted, "manage").status,
    0,
  );
  submit("owner", restricted, { owner: "second", reason: "Coverage" });
  const before = history(db, restricted);
  for (const args of [
    ["revoke", "second", "opening", restricted],
    ["grant", "second", "opening", restricted, "read"],
  ]) {
    const failed = cli(...args);
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /Hand over/);
    assert.equal(work(db, "second").length, 2);
  }
  submit("confirm", restricted, { placement: p });
  submit("status", restricted, { status: "closed", reason: "Filled" });
  submit("status", restricted, {
    status: "archived",
    reason: "Keep check-ins",
    keepTasks: true,
  });
  assert.equal(cli("revoke", "second", "opening", restricted).status, 1);
  const tasks = Object.values(state(restricted).tasks);
  submit("task", restricted, { task: tasks[0].id }, "second");
  submit("owner", restricted, { owner: "lead", reason: "Handover" }, "second");
  assert.equal(cli("revoke", "second", "opening", restricted).status, 0);
  assert.equal(state(restricted).tasks[tasks[0].id].owner, "second");
  assert.equal(state(restricted).tasks[tasks[1].id].owner, "lead");
  assert.deepEqual(history(db, restricted).slice(0, before.length), before);
  const ordinary = add(),
    next = place(ordinary);
  grant(db, "second", "client", client, "manage");
  grant(db, "second", "opening", ordinary, "manage");
  submit("owner", ordinary, { owner: "second", reason: "Cover ordinary" });
  assert.equal(cli("revoke", "second", "opening", ordinary).status, 0);
  assert.equal(cli("grant", "second", "client", client, "read").status, 1);
  submit("confirm", ordinary, { placement: next });
  for (const task of Object.values(state(ordinary).tasks))
    submit("task", ordinary, { task: task.id }, "second");
  assert.equal(cli("grant", "second", "client", client, "read").status, 0);
  assert.equal(work(db, "second").length, 0);
  assert.equal(detail(db, "second", ordinary).canWrite, false);
});

test("batch intake authorizes each line and grants only the newly created opening", () => {
  const { db, client, batch, submit, add, clock } = setup();
  grant(db, "second", "client", client, "label");
  grant(db, "second", "batch", batch, "manage");
  const other = submit("batch", client, { name: "Other" }).id;
  const sibling = add("fixed", 1, {
    restricted: true,
    grantCreator: true,
    batch,
    ref: "PRIVATE",
  });
  const line = {
    line: "1",
    title: "Consultant",
    batch,
    mode: "fixed",
    target: 1,
    owner: "second",
  };
  const rows = intakeLines(
    db,
    "second",
    client,
    "req",
    [
      line,
      { ...line, line: "2", batch: other },
      { ...line, line: "3", batch: null },
      { ...line, line: "4", ref: "PRIVATE", link: sibling },
      { ...line, line: "5", restricted: true },
    ],
    { clock },
  );
  assert.deepEqual(
    rows.map((x) => x.outcome),
    ["created", "invalid", "invalid", "invalid", "conflict"],
  );
  assert.equal(detail(db, "second", rows[0].id).canWrite, true);
  assert.throws(() => detail(db, "second", sibling));
  const fixed = intakeLines(
    db,
    "second",
    client,
    "req",
    [line, { ...line, line: "5", restricted: true, grantCreator: true }],
    { clock },
  );
  assert.equal(fixed[0].id, rows[0].id);
  assert.equal(fixed[1].outcome, "created");
  assert.equal(detail(db, "second", fixed[1].id).restricted, true);
  grant(db, "second", "client", client, null);
  assert.equal(
    intakeLines(db, "second", client, "fresh", [line], { clock })[0].outcome,
    "invalid",
  );
  db.close();
});

test("retired capacity is distinct from a released placement; replacement cites the release fact", () => {
  const { db, add, submit, state, offer } = setup(),
    o = add("fixed", 2);
  const unused = Object.keys(state(o).seats);
  submit("capacity", o, {
    mode: "rolling",
    retire: unused,
    reason: "Change mandate",
  });
  const first = offer(o);
  for (const vacancy of unused)
    assert.throws(() => submit("accept", o, { offer: first, vacancy }), /空缺/);
  submit("accept", o, { offer: first });
  const p = Object.values(state(o).placements)[0];
  assert.equal(p.previous, null);
  assert.ok(!unused.includes(p.seat));
  submit("confirm", o, { placement: p.id });
  submit("depart", o, { placement: p.id, reason: "Departure" });
  const release = history(db, o).find((e) => e.kind === "depart");
  submit("accept", o, { offer: offer(o), vacancy: p.seat });
  const replacement = Object.values(state(o).placements).at(-1),
    accepted = history(db, o).filter((e) => e.kind === "accept");
  assert.equal(accepted[0].payload.replacement, false);
  assert.equal(accepted[1].payload.replacement, true);
  assert.equal(replacement.previous, p.id);
  assert.equal(replacement.releaseEvent, release.id);
  assert.equal(accepted[1].payload.previous, p.id);
  assert.equal(accepted[1].payload.releaseEvent, release.id);
  db.close();
});

for (const mode of ["rolling", "unknown"]) {
  for (const cancel of ["seat", "reduce", "convert"]) {
    test(`a used fixed vacancy withdrawn by ${cancel} stays closed under ${mode} hiring`, () => {
      const { db, add, place, offer, submit, state, version } = setup();
      try {
        const o = add(),
          first = place(o),
          seat = state(o).placements[first].seat;
        submit("confirm", o, { placement: first });
        submit("depart", o, { placement: first, reason: "Left" });
        const departed = state(o).placements[first],
          before = history(db, o);
        if (cancel === "seat")
          submit("seat", o, {
            seat,
            action: "retire",
            reason: "Client cancelled",
          });
        if (cancel === "reduce")
          submit("capacity", o, {
            mode: "fixed",
            target: 0,
            retire: [seat],
            reason: "Reduced headcount",
          });
        submit("capacity", o, {
          mode,
          retire: cancel === "convert" ? [seat] : [],
          reason: "New mandate",
        });
        const issued = offer(o, "New hire"),
          atVersion = version(o);
        assert.deepEqual(detail(db, "lead", o).replacementVacancies, []);
        assert.throws(
          () => submit("accept", o, { offer: issued, vacancy: seat }),
          /空缺/,
        );
        assert.equal(version(o), atVersion);
        assert.equal(state(o).offers[issued].state, "issued");
        submit("accept", o, { offer: issued });
        const s = state(o),
          hired = Object.values(s.placements).at(-1);
        assert.notEqual(hired.seat, seat);
        assert.equal(hired.previous, null);
        assert.equal(hired.releaseEvent, null);
        assert.deepEqual(s.placements[first], departed);
        assert.deepEqual(history(db, o).slice(0, before.length), before);
        assert.equal(
          history(db, o).filter((e) => e.kind === "confirm").length,
          1,
        );
      } finally {
        db.close();
      }
    });
  }
}
