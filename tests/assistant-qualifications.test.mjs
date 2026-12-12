import test from "node:test";
import assert from "node:assert/strict";
import { interviewRows } from "../lib/assistant-interviews.mjs";
import { freeReviewRows } from "../lib/assistant-free.mjs";

test("preparation preserves who approved the work in a short profile", () => {
  for (const [language, text, quote, topic] of [
    ["en", "I counted cartons. The supervisor signed off.", "I counted cartons.", "counted cartons"],
    ["zh-HK", "我整理到貨清單，由主管確認總數。", "我整理到貨清單", "整理到貨清單"],
  ]) {
    const source = { id: "A1", kind: "profile", text };
    const selection = { subject: "A", source: source.id, quote, topic, focus: "example" };
    const value = interviewRows({ rows: [selection] }, { sources: [source] }, language);
    assert.equal(value.rows[0].quote, text);
    assert.ok(value.rows[0].question.includes(topic));
  }
});

test("unmeasured outcomes do not imply a change in the person's duties", () => {
  for (const [language, text, proposed, neutral] of [
    ["en", "I prepared the report. I did not measure the outcome.", "You no longer prepared reports.", /Which parts, if any/],
    ["zh-HK", "我負責撰寫報告，未有成效數據。", "你不再參與撰寫報告。", /哪些工作由您親自負責/],
  ]) {
    const source = { id: "A1", kind: "profile", text };
    const row = { subject: "A", source: "A1", quote: text, answer: proposed, question: language === "en" ? "What changed?" : "有哪些改變？" };
    const value = freeReviewRows({ rows: [row] }, { sources: [source], language });
    assert.equal(value.rows[0].quote, text);
    assert.match(value.rows[0].question, neutral);
  }
});
