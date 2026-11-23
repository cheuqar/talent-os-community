import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./support.mjs";
import { documents, importDocument } from "../lib/documents.mjs";
import { grant } from "../lib/scope.mjs";
test("source documents retain original bytes and respect client and opening grants", () => {
  const { db, client, add } = setup();
  try {
    const id = add();
    for (const [kind, target] of [
      ["client", client],
      ["opening", id],
    ]) {
      const source = {
        kind,
        target,
        title: "Example",
        filename: "brief.txt",
        bytes: Buffer.from("Original"),
      };
      importDocument(db, source);
      importDocument(db, source);
    }
    assert.equal(documents(db, "lead").length, 2);
    grant(db, "second", "client", client, "label");
    grant(db, "second", "opening", id, "read");
    const [allowed] = documents(db, "second");
    assert.equal(allowed.kind, "opening");
    assert.equal(documents(db, "second").length, 1);
    assert.equal(
      Buffer.from(
        documents(db, "second", allowed.id).content,
        "base64",
      ).toString(),
      "Original",
    );
    const hidden = documents(db, "lead").find((row) => row.kind === "client");
    assert.throws(() => documents(db, "second", hidden.id));
  } finally {
    db.close();
  }
});
