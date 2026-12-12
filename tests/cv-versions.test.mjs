import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./support.mjs";
import { grant } from "../lib/scope.mjs";
import { migrateWorkspace } from "../lib/store.mjs";
import {
  candidateCv,
  maxCvBytes,
  parseCvVersion,
  replaceCv,
  restoreCv,
  talentProfile,
} from "../lib/talent.mjs";

const original = Buffer.from("%PDF-1.4\nfirst revision\n%%EOF");
const updated = Buffer.from("%PDF-1.7\nsecond revision\n%%EOF");

function fixture(t) {
  const context = setup();
  t.after(() => context.db.close());
  const { id } = context.submit("talent", "workspace", {
    name: "Robin Example",
    headline: "Analyst",
  });
  return { ...context, id };
}

test("v5 upgrades in place, with a legacy CV at v1 and no fabricated history", (t) => {
  const { db, id } = fixture(t);
  db.exec("DROP TABLE candidate_cv_history; PRAGMA user_version=5;");
  db.prepare("INSERT INTO candidate_cvs VALUES(?,?,?)").run(
    id,
    "original.pdf",
    original,
  );
  migrateWorkspace(db);
  migrateWorkspace(db);
  assert.equal(db.pragma("user_version", { simple: true }), 6);
  const p = talentProfile(db, "lead", id);
  assert.equal(p.cvVersion, 1);
  assert.deepEqual(p.cvHistory, []);
  assert.deepEqual(candidateCv(db, "lead", id, 1).bytes, original);
  assert.deepEqual(replaceCv(db, "lead", id, "second.pdf", updated, 1), {
    version: 2,
  });
  assert.deepEqual(candidateCv(db, "lead", id, 1), {
    filename: "original.pdf",
    bytes: original,
  });
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});

test("each restore creates a new version while pinned links retain their exact files", (t) => {
  const { db, id } = fixture(t);
  assert.equal(talentProfile(db, "lead", id).cvVersion, 0);
  assert.throws(() => candidateCv(db, "lead", id), { status: 404 });
  assert.throws(() => restoreCv(db, "lead", id, 1, 0), { status: 404 });
  replaceCv(db, "lead", id, "path/履歷.pdf", original, 0);
  replaceCv(db, "lead", id, "updated.pdf", updated, 1);
  assert.deepEqual(restoreCv(db, "lead", id, 1, 2), { version: 3 });
  const p = talentProfile(db, "lead", id);
  assert.equal(p.cvVersion, 3);
  assert.equal(p.filename, "履歷.pdf");
  assert.deepEqual(
    p.cvHistory.map(({ version }) => version),
    [2, 1],
  );
  for (const file of p.cvHistory) {
    assert.equal(file.bytes, undefined);
    assert.ok(Number.isFinite(Date.parse(file.archivedAt)));
  }
  assert.deepEqual(candidateCv(db, "lead", id), candidateCv(db, "lead", id, 1));
  assert.deepEqual(restoreCv(db, "lead", id, 2, 3), { version: 4 });
  for (const version of [1, 2, 3, 4]) {
    const file = candidateCv(db, "lead", id, version);
    assert.equal(file.filename, version % 2 ? "履歷.pdf" : "updated.pdf");
    assert.deepEqual(file.bytes, version % 2 ? original : updated);
  }
  assert.deepEqual(
    db
      .prepare(
        "SELECT version,restoredFrom,archivedBy FROM candidate_cv_history ORDER BY version",
      )
      .all(),
    [
      { version: 1, restoredFrom: null, archivedBy: "lead" },
      { version: 2, restoredFrom: 1, archivedBy: "lead" },
      { version: 3, restoredFrom: 2, archivedBy: "lead" },
    ],
  );
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});

test("stale, missing and invalid versions never overwrite a more recent upload", (t) => {
  const { db, id } = fixture(t);
  assert.equal(parseCvVersion("0", true), 0);
  assert.equal(parseCvVersion("12"), 12);
  for (const value of [
    null,
    undefined,
    "",
    "01",
    "-1",
    "1e2",
    " 1",
    "1.1",
    "9007199254740992",
  ]) {
    assert.throws(() => parseCvVersion(value, true), { status: 422 });
  }
  assert.throws(() => parseCvVersion("0"), { status: 422 });
  replaceCv(db, "lead", id, "first.pdf", original, 0);
  assert.throws(() => replaceCv(db, "lead", id, "stale.pdf", updated, 0), {
    status: 409,
  });
  replaceCv(db, "lead", id, "second.pdf", updated, 1);
  assert.throws(() => restoreCv(db, "lead", id, 1, 1), { status: 409 });
  assert.throws(() => restoreCv(db, "lead", id, 1), { status: 422 });
  assert.throws(() => restoreCv(db, "lead", id, 2, 2), { status: 404 });
  assert.throws(() => restoreCv(db, "lead", id, 99, 2), { status: 404 });
  assert.throws(() => candidateCv(db, "lead", id, 99), { status: 404 });
  assert.throws(() => replaceCv(db, "lead", id, "stale.pdf", original, 1), {
    status: 409,
  });
  assert.equal(talentProfile(db, "lead", id).cvVersion, 2);
  assert.deepEqual(candidateCv(db, "lead", id).bytes, updated);
});

test("shared openings do not reveal CV metadata and writes recheck the active curator", (t) => {
  const { db, id, add, submit } = fixture(t);
  const opening = add();
  submit("application", opening, { person: id });
  grant(db, "second", "opening", opening, "manage");
  replaceCv(db, "lead", id, "first.pdf", original, 0);
  replaceCv(db, "lead", id, "second.pdf", updated, 1);
  const other = talentProfile(db, "second", id);
  for (const key of ["filename", "cvVersion", "cvHistory"])
    assert.equal(other[key], undefined);
  assert.throws(() => candidateCv(db, "second", id, 1), { status: 404 });
  assert.throws(() => restoreCv(db, "second", id, 1, 2), { status: 403 });
  db.prepare("UPDATE users SET enabled=0 WHERE id='lead'").run();
  assert.throws(() => restoreCv(db, "lead", id, 1, 2), { status: 403 });
  assert.throws(() => candidateCv(db, "lead", id, 2), { status: 404 });
  db.prepare("UPDATE users SET enabled=1 WHERE id='lead'").run();
  db.prepare("UPDATE pool_profiles SET curator='second' WHERE person=?").run(
    id,
  );
  assert.throws(() => candidateCv(db, "lead", id, 1), { status: 404 });
  assert.throws(() => restoreCv(db, "lead", id, 1, 2), { status: 403 });
  assert.throws(() => replaceCv(db, "lead", id, "later.pdf", original, 2), {
    status: 403,
  });
  assert.equal(talentProfile(db, "second", id).cvVersion, 2);
});

test("invalid PDFs and failed writes leave the current CV and its history unchanged", (t) => {
  const { db, id } = fixture(t);
  replaceCv(db, "lead", id, "first.pdf", original, 0);
  replaceCv(db, "lead", id, "second.pdf", updated, 1);
  const before = talentProfile(db, "lead", id);
  for (const [filename, bytes, status] of [
    ["invalid.pdf", Buffer.from("not a PDF"), 422],
    ["wrong.txt", original, 422],
    ["bad\nname.pdf", original, 422],
    ["large.pdf", Buffer.alloc(maxCvBytes + 1), 413],
  ])
    assert.throws(() => replaceCv(db, "lead", id, filename, bytes, 2), {
      status,
    });
  db.exec(`CREATE TRIGGER stop_cv_update BEFORE UPDATE ON candidate_cvs
    BEGIN SELECT RAISE(ABORT, 'write failed'); END`);
  assert.throws(() => restoreCv(db, "lead", id, 1, 2), /write failed/);
  assert.throws(
    () => replaceCv(db, "lead", id, "third.pdf", original, 2),
    /write failed/,
  );
  assert.deepEqual(talentProfile(db, "lead", id), before);
  assert.deepEqual(candidateCv(db, "lead", id).bytes, updated);
  assert.deepEqual(candidateCv(db, "lead", id, 1).bytes, original);
});

test("the same curator can only restore earlier versions of the selected person's CV", (t) => {
  const { db, id, submit } = fixture(t);
  const other = submit("talent", "workspace", { name: "Alex Example" }).id;
  replaceCv(db, "lead", id, "first.pdf", original, 0);
  replaceCv(db, "lead", id, "second.pdf", updated, 1);
  replaceCv(db, "lead", other, "other.pdf", updated, 0);
  assert.throws(() => restoreCv(db, "lead", other, 1, 1), { status: 404 });
  assert.equal(talentProfile(db, "lead", other).cvHistory.length, 0);
  assert.equal(candidateCv(db, "lead", other, 1).filename, "other.pdf");
  assert.equal(candidateCv(db, "lead", id, 1).filename, "first.pdf");
});

test("attachments require the browser version and recheck the session after streaming", async (t) => {
  // Substitute only the two Next.js request boundaries. All file handling,
  // authorisation, transactions and version checks use the real route.
  const { registerHooks } = await import("node:module");
  const { login } = await import("../lib/store.mjs");
  const { db, id } = fixture(t);
  const cookie = "unit_session";
  let token = login(db, "lead", "fictional-password");
  const standIn =
    "data:text/javascript," +
    encodeURIComponent(`
    export let cookies, organizationSession;
    export function configure(read, session) {
      cookies = read;
      organizationSession = session;
    }
  `);
  const boundary = await import(standIn);
  boundary.configure(
    () => ({ get: (key) => key === cookie && { value: token } }),
    () => ({
      cookie,
      db: {
        prepare: db.prepare.bind(db),
        transaction: db.transaction.bind(db),
        close() {},
      },
    }),
  );
  const intercepted = new Set();
  const hooks = registerHooks({
    resolve(specifier, context, resolve) {
      if (
        context.parentURL?.endsWith("/api/attachments/route.js") &&
        ["next/headers", "../../../lib/organizations.mjs"].includes(specifier)
      ) {
        intercepted.add(specifier);
        return { url: standIn, shortCircuit: true };
      }
      return resolve(specifier, context);
    },
  });
  const { GET, POST } = await import("../app/api/attachments/route.js").finally(
    () => hooks.deregister(),
  );
  assert.equal(intercepted.size, 2);
  const url = "http://localhost/api/attachments?kind=cv&id=" + id;
  const upload = (body, expected) =>
    POST(
      new Request(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/pdf",
          "X-File-Name": "current.pdf",
          ...(expected === undefined
            ? {}
            : { "X-CV-Version": String(expected) }),
        },
        body,
        duplex: "half",
      }),
    );
  const restore = (expected) =>
    POST(
      new Request(url + "&restore=1", {
        method: "POST",
        headers: { "X-CV-Version": String(expected) },
      }),
    );
  const wrongOrg = new Request(url + "&org=one", {
    headers: { "X-Talent-Organization": "two" },
  });
  assert.equal((await GET(wrongOrg)).status, 400);
  const wrongOrigin = new Request(url + "&restore=1", {
    method: "POST",
    headers: { origin: "null", host: "localhost", "X-CV-Version": "0" },
  });
  assert.equal((await POST(wrongOrigin)).status, 403);
  assert.equal((await upload(original)).status, 422);
  assert.equal((await upload(original, 0)).status, 200);
  assert.equal((await upload(updated, 0)).status, 409);
  assert.equal((await upload(updated, 1)).status, 200);
  assert.equal((await restore(1)).status, 409);
  assert.deepEqual(await (await restore(2)).json(), { ok: true, version: 3 });
  const prior = await GET(new Request(url + "&version=2"));
  assert.equal(prior.status, 200);
  assert.match(prior.headers.get("cache-control"), /no-store/);
  assert.deepEqual(Buffer.from(await prior.arrayBuffer()), updated);
  assert.equal((await GET(new Request(url + "&version=0"))).status, 422);
  assert.equal((await GET(new Request(url + "&version=99"))).status, 404);
  const stream = (duringUpload) =>
    new ReadableStream(
      {
        pull(controller) {
          duringUpload();
          controller.enqueue(updated);
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
  const competing = stream(() =>
    replaceCv(db, "lead", id, "new.pdf", original, 3),
  );
  assert.equal((await upload(competing, 3)).status, 409);
  const reassigned = stream(() =>
    db
      .prepare("UPDATE pool_profiles SET curator='second' WHERE person=?")
      .run(id),
  );
  assert.equal((await upload(reassigned, 4)).status, 403);
  db.prepare("UPDATE pool_profiles SET curator='lead' WHERE person=?").run(id);
  const loggedOut = stream(() => db.prepare("DELETE FROM sessions").run());
  assert.equal((await upload(loggedOut, 4)).status, 401);
  assert.equal((await restore(4)).status, 401);
  token = login(db, "second", "fictional-password");
  assert.equal((await GET(new Request(url + "&version=1"))).status, 404);
  assert.equal((await restore(4)).status, 403);
  assert.equal(talentProfile(db, "lead", id).cvVersion, 4);
  assert.equal(candidateCv(db, "lead", id).filename, "new.pdf");
  assert.deepEqual(candidateCv(db, "lead", id).bytes, original);
});
