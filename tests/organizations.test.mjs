import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { organizationSession } from "../lib/organizations.mjs";

test("profiles preserve an existing directory and isolate people and sessions", () => {
  const before = process.cwd();
  const env = process.env.TALENT_WORKSPACE;
  const dir = mkdtempSync(path.join(tmpdir(), "talent-org-"));
  try {
    process.chdir(dir);
    process.env.TALENT_WORKSPACE = "original";
    const original = organizationSession(null);
    original.db
      .prepare("INSERT INTO people VALUES(?,?)")
      .run("one", "Example Person");
    original.db.close();
    mkdirSync("data/second");
    writeFileSync(
      "data/original/organizations.json",
      JSON.stringify([
        { id: "first", name: "First agency", workspace: "original" },
        { id: "second", name: "Second agency", workspace: "second" },
      ]),
    );
    const first = organizationSession("first"),
      second = organizationSession("second");
    try {
      assert.equal(
        first.db.prepare("SELECT name FROM people").get().name,
        "Example Person",
      );
      assert.equal(
        second.db.prepare("SELECT count(*) n FROM people").get().n,
        0,
      );
      assert.notEqual(first.cookie, second.cookie);
      assert.throws(() => organizationSession(null), { status: 400 });
      assert.throws(() => organizationSession("original"), /找不到/);
      writeFileSync(
        "data/original/organizations.json",
        JSON.stringify([
          { id: "north", name: "North", workspace: "shared" },
          { id: "south", name: "South", workspace: "SHARED" },
        ]),
      );
      assert.throws(
        () => organizationSession("south"),
        /Invalid organization registry/,
      );
    } finally {
      first.db.close();
      second.db.close();
    }
  } finally {
    process.chdir(before);
    if (env === undefined) delete process.env.TALENT_WORKSPACE;
    else process.env.TALENT_WORKSPACE = env;
    rmSync(dir, { recursive: true, force: true });
  }
});
