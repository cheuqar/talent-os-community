import test from "node:test";
import assert from "node:assert/strict";
import { selectedSection } from "../lib/assistant-sections.mjs";
import {
  previewEvidence,
  authorizeEvidence,
  approvedEvidence,
} from "../lib/assistant.mjs";
import { setup } from "./support.mjs";

const base = (opening) => ({
  language: "en",
  opening,
  people: [],
  question: "Who signs the final dispatch log?",
  provider: "openai",
  model: "gpt-5.4-mini",
});

test("source sections preserve every character and never split a surrogate pair at the boundary", () => {
  for (const text of [
    "班".repeat(7999) + "📦" + "倉".repeat(10500),
    "Review the dispatch register.\n".repeat(680),
    "x".repeat(7999) + " " + "y".repeat(8000),
  ]) {
    const first = selectedSection(text);
    const parts = Array.from(
      { length: first.sectionCount },
      (_, n) => selectedSection(text, n).text,
    );
    assert.equal(parts.join(""), text);
    assert.ok(parts.every((p) => p.length <= 8000 && p.isWellFormed()));
    assert.equal(first.partial, true);
    assert.throws(() => selectedSection(text, parts.length), { status: 422 });
  }
  assert.deepEqual(selectedSection("whole source"), {
    text: "whole source",
    shortened: false,
  });
});

test("a recruiter can reach a late addendum while only the selected redacted section is released", (t) => {
  const { db, add, submit } = setup();
  t.after(() => db.close());
  const opening = add("fixed", 2, {
    title: "Dispatch planner",
    brief:
      "FIRST-PAGE ONLY\n" +
      "Weekly delivery checks.\n".repeat(410) +
      "The violet desk signs the weekend log. ops@example.test",
  });
  const common = base(opening);
  const first = previewEvidence(db, "lead", common, "session");
  const next = { ...common, sections: { J1: 1 } };
  const second = previewEvidence(db, "lead", next, "session");
  assert.doesNotMatch(first.sources[0].text, /violet desk/);
  assert.equal(second.sources[0].section, 1);
  assert.match(second.sources[0].text, /violet desk/);
  assert.doesNotMatch(second.sources[0].text, /ops@example|FIRST-PAGE ONLY/);
  assert.notEqual(first.token, second.token);
  const confirmed = { ...next, token: second.token, confirm: true };
  const approved = {
    ...confirmed,
    ...authorizeEvidence(db, "lead", confirmed, "session"),
  };
  assert.equal(
    approvedEvidence(db, "lead", approved, "session").sources[0].section,
    1,
  );
  assert.throws(
    () =>
      approvedEvidence(db, "lead", { ...approved, sections: {} }, "session"),
    { status: 409 },
  );
  const focus = { id: "J1", pin: second.sources[0].pin, quote: "violet desk" };
  assert.equal(
    previewEvidence(db, "lead", { ...next, focus }, "session").sources[0].text,
    "violet desk",
  );
  assert.throws(
    () => previewEvidence(db, "lead", { ...common, focus }, "session"),
    { status: 409 },
  );
  for (const sections of [
    [],
    null,
    { J1: 2 },
    { J1: 1.5 },
    { J1: -1 },
    { A1: 0 },
    { constructor: 1 },
  ])
    assert.throws(() => previewEvidence(db, "lead", { ...common, sections }), {
      status: 422,
    });
  submit("revise", opening, {
    brief: "Current short draft.",
    nextAction: "Send draft.",
    reason: "Client changed the remit.",
  });
  assert.throws(() => approvedEvidence(db, "lead", approved, "session"), {
    status: 422,
  });
});

test("a Chinese section boundary preserves quantities and withholds an oversized incomplete identifier", () => {
  for (const [prefix, quantity] of [
    [7997, "98.5%"],
    [7999, "12人"],
    [7998, "218"],
    [7998, "十二萬"],
  ]) {
    const original = "項".repeat(prefix) + quantity + "為要求。";
    const first = selectedSection(original).text,
      second = selectedSection(original, 1).text;
    assert.equal(first + second, original);
    assert.ok(second.startsWith(quantity));
  }
  const huge = "班。" + "2".repeat(16004) + "。已收貨。";
  const parts = Array.from(
    { length: selectedSection(huge).sectionCount },
    (_, i) => selectedSection(huge, i).text,
  );
  assert.equal(parts.join(""), "班。。已收貨。");
});
