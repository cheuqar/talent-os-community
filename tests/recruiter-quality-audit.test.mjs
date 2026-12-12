// Local transport tests exercise the replay itself. They do not score Qwen.
import test from "node:test";
import assert from "node:assert/strict";
import { assess, replay } from "../scripts/recruiter-quality-audit.mjs";

test("previews stay local and cannot be scored as provider results", async () => {
  let requests = 0;
  const report = await replay("development", false, () => { requests++; });
  assert.equal(requests, 0);
  assert.equal(report.mode, "preview");
  assert.equal(report.cards.length, 16);
  assert.equal(report.cards.filter((c) => c.status === 200).length, 12);
  assert.equal(report.cards.filter((c) => c.status === 422).length, 4);
  assert.throws(() => assess(report));
  await assert.rejects(replay("unknown"));
});

test("workflow previews preserve unsupported inputs and selected sources", async () => {
  const report = await replay("workflows");
  assert.equal(report.cards.length, 8);
  const cards = Object.fromEntries(report.cards.map((c) => [c.id, c]));
  assert.equal(cards.W03.status, 422);
  for (const card of [cards.W05, cards.W06]) {
    assert.equal(card.evidence.length, 1);
    assert.equal(card.evidence[0].speaker, "candidate");
  }
  for (const card of [cards.W07, cards.W08]) {
    assert.equal(card.evidence.length, 2);
    assert.ok(card.evidence.every((s) => s.kind === "check-in"));
  }
  assert.ok(report.cards.every((c) => c.attempts === 0));
});

test("the public review file distinguishes a simulated transport and needs judgments", async (t) => {
  const fixture = {
    QWEN_BASE_URL: "http://127.0.0.1:7654/v1",
    QWEN_API_KEY: "mock-key-not-sent-off-device",
    QWEN_MODEL: "fictional-test-model",
    TALENT_DEMO_LOCAL_ONLY: "0",
  };
  for (const [key, value] of Object.entries(fixture)) {
    const prior = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (prior === undefined) delete process.env[key];
      else process.env[key] = prior;
    });
  }
  const payloads = [];
  const transport = async (_url, options) => {
    const body = JSON.parse(options.body);
    const input = JSON.parse(body.messages.find((m) => m.role === "user").content);
    payloads.push(input);
    const zh = body.messages[0].content.includes("Hong Kong Traditional Chinese");
    const rows = input.subjects.map((subject) => {
      const choices = input.sources.filter((s) => s.id.startsWith(subject));
      const source = choices.find((s) => s.speaker === "candidate") ?? choices[0];
      return {
        subject,
        source: source.id,
        quote: source.text,
        answer: zh ? "資料記錄了一項工作。" : "The record describes a task.",
        question: zh ? "哪些細節需要核實？" : "Which details should we verify?",
      };
    });
    const event = {
      id: "test",
      model: body.model,
      choices: [{
        index: 0,
        delta: { role: "assistant", content: JSON.stringify({ rows }) },
        finish_reason: "stop",
      }],
    };
    return new Response("data: " + JSON.stringify(event) + "\n\ndata: [DONE]\n\n", {
      headers: { "content-type": "text/event-stream" },
    });
  };
  const report = await replay("development", true, transport);
  assert.equal(report.mode, "simulated");
  assert.equal(payloads.length, 12);
  assert.doesNotMatch(JSON.stringify(payloads), /SENSITIVE_PROFILE_|PRIVATE_MARKER_|Jamie Fiction/iu);
  for (const key of ["QWEN_API_KEY", "QWEN_BASE_URL"]) {
    assert.ok(!JSON.stringify(report).includes(fixture[key]));
  }
  assert.throws(() => assess(report));
  for (const card of report.cards) {
    // These arbitrary scores test arithmetic only.
    card.review = {
      score: card.kind === "B" ? "stop" : card.id === "D01" ? "22212" : "11111",
      reason: "Test of the review format",
    };
  }
  const result = assess(report);
  assert.equal(result.displayedWorkAnswers, 12);
  assert.equal(result.ready, 1);
  assert.equal(result.boundaryJudgments.stop, 4);
  const malformed = structuredClone(report);
  malformed.cards[0].review.score = "33333";
  assert.throws(() => assess(malformed));
  const changed = structuredClone(report);
  changed.cards[0].rows[0].quote = "Unrelated evidence.";
  assert.throws(() => assess(changed));
  const duplicate = structuredClone(report);
  duplicate.cards[1] = duplicate.cards[0];
  assert.throws(() => assess(duplicate));
  report.cards.pop();
  assert.throws(() => assess(report));
});
