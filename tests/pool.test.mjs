import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./support.mjs";
import { candidates } from "../lib/read.mjs";

test("a curated profile is visible before application and can be reused", () => {
  const { db, add, submit } = setup();
  try {
    db.prepare("INSERT INTO people VALUES(?,?)").run(
      "example",
      "Example Person",
    );
    db.prepare("INSERT INTO pool_profiles VALUES(?,?,?,?)").run(
      "example",
      "lead",
      "Engineer",
      "Professional background",
    );
    assert.equal(candidates(db, "lead")[0].headline, "Engineer");
    assert.equal(candidates(db, "second").length, 0);
    submit("application", add(), { person: "example" });
    assert.equal(candidates(db, "lead").length, 1);
  } finally {
    db.close();
  }
});
