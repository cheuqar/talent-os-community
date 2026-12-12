import test from "node:test";
import assert from "node:assert/strict";
import { freeReviewRows } from "../lib/assistant-free.mjs";
import { askModel } from "../lib/assistant-models.mjs";
import { previewEvidence } from "../lib/assistant.mjs";
import { importInterview } from "../lib/interviews.mjs";
import { setup } from "./support.mjs";
import { stream } from "./assistant-fixture.mjs";

const env = { QWEN_BASE_URL: "http://127.0.0.1:8000/v1" };
const choice = { provider: "qwen", model: "Qwen/Qwen4-35B-A3B" };

async function simulate(preview, rows) {
  let request;
  const result = await askModel(preview, choice, {
    env,
    fetch: async (_url, options) => {
      const { messages } = JSON.parse(options.body);
      request = {
        instructions: messages[0].content,
        input: JSON.parse(messages[1].content),
      };
      return stream("qwen", JSON.stringify({ rows }));
    },
  });
  return { ...request, rows: result.rows };
}

for (const language of ["en", "zh-HK"]) {
  const en = language === "en";
  const duty = en
    ? "Only the controller can approve vendor payments"
    : "只有財務主管可以批核供應商款項";
  const profile = en ? "Prepared invoices." : "負責整理發票。";
  const remark = en ? "I checked receipts." : "我負責核對收據。";
  const invented = en ? "managed a team" : "帶領團隊";
  const question = en
    ? "How did you approve vendor payments when you managed a team?"
    : "您帶領團隊時如何批核供應商款項？";
  const role = {
    id: "J1",
    kind: "opening",
    text: "Finance assistant\n" + duty + (en ? "." : "。"),
  };
  const sources = [
    { id: "A1", kind: "profile", text: profile },
    { id: "B3", kind: "interview", speaker: "candidate", text: remark },
  ];
  const replies = sources.map(({ id, text }) => ({
    subject: id[0],
    source: id,
    quote: text,
    answer: text,
    question,
    roleQuote: en ? "approve vendor payments" : "批核供應商款項",
    questionContext: { source: "B9", quote: invented, link: "never-trusted" },
  }));
  test(
    language +
      " a duty copied from the brief cannot become a personal observation",
    async () => {
      const { rows } = await simulate(
        {
          language,
          question: en
            ? "What work can each person confirm?"
            : "各人可確認哪些工作？",
          subjects: [{ id: "A" }, { id: "B" }],
          sources: [role, ...sources],
        },
        replies.map((row, index) => ({
          ...row,
          answer: index
            ? duty
            : en
              ? "They approve vendor payments."
              : "曾批核供應商款項。",
        })),
      );
      for (const [index, row] of rows.entries()) {
        assert.match(row.answer, en ? /does not establish/ : /未能確認/);
        assert.equal(row.quote, sources[index].text);
        assert.equal(row.questionContext.quote, duty);
      }
    },
  );
  test(
    language +
      " keeps profile and reviewed speaker evidence separate from the shared job sentence",
    async () => {
      const { rows, instructions, input } = await simulate(
        {
          language,
          question: en
            ? "Compare the recorded work against the brief."
            : "請按職位要求比較兩人的經驗。",
          subjects: [{ id: "A" }, { id: "B" }],
          sources: [role, ...sources],
        },
        replies,
      );
      assert.match(instructions, /roleQuote/);
      assert.equal(input.sources[0].contextOnly, true);
      assert.equal(rows.length, 2);
      for (const [i, row] of rows.entries()) {
        assert.equal(row.source, sources[i].id);
        assert.equal(row.quote, sources[i].text);
        assert.equal(row.answer, sources[i].text);
        assert.deepEqual(row.questionContext, { source: "J1", quote: duty });
        assert.ok(row.question.includes(duty));
        assert.match(
          row.question,
          en ? /Have you done comparable work/ : /有相關工作的例子嗎/,
        );
        assert.ok(!JSON.stringify(row).includes(invented));
        assert.equal(row.roleQuote, undefined);
      }
    },
  );

  test(
    language +
      " unapproved, ambiguous and unverified job duties fall back to a personal question",
    () => {
      for (const [index, source] of sources.entries()) {
        const reply = replies[index];
        for (const [brief, patch] of [
          [null, {}],
          [{ ...role, localOnly: true }, {}],
          [{ ...role, omitted: true }, {}],
          [{ ...role, titleOnly: true }, {}],
          [{ ...role, text: role.text + "\n" + duty }, {}],
          [role, { roleQuote: invented }],
          [role, { roleQuote: "Finance assistant" }],
          [role, { roleQuote: "18 payments" }],
          [role, { roleQuote: { source: "J1", text: duty } }],
          [role, { roleQuote: undefined, questionContext: undefined }],
          [role, { roleQuote: undefined }],
        ]) {
          const {
            rows: [row],
          } = freeReviewRows(
            { rows: [{ ...reply, ...patch }] },
            { language, sources: [source, ...(brief ? [brief] : [])] },
          );
          assert.equal(row.questionContext, undefined);
          assert.equal(row.quote, source.text);
          assert.ok(!row.question.includes(invented));
          assert.ok(!row.question.includes(reply.roleQuote));
          assert.match(
            row.question,
            en ? /If approval was needed/ : /如需批核/,
          );
        }
      }
    },
  );
}

test("a follow-up retains the selected job section and only one person's quoted words, or omits the brief entirely", async (t) => {
  const { db, add, submit } = setup();
  t.after(() => db.close());
  const duty = "Verify 218 payment files";
  const opening = add("fixed", 1, {
    title: "Payments analyst",
    brief:
      "Review supplier invoices.\n" +
      "Reconcile delivery notes.\n".repeat(325) +
      duty +
      ".",
  });
  const person = "fictional-review";
  db.prepare("INSERT INTO people VALUES(?,?)").run(person, "Example Person");
  db.prepare("INSERT INTO pool_profiles VALUES(?,?,?,?)").run(
    person,
    "lead",
    "Clerk",
    "Only in the full profile.",
  );
  submit("application", opening, { person });
  const bytes = Buffer.alloc(64);
  bytes.write("RIFF");
  bytes.write("WAVE", 8);
  const quote = "I organised receipts.";
  const recording = importInterview(db, "lead", {
    opening,
    person,
    bytes,
    consent: true,
    reviewed: true,
    title: "Review",
    segments: [
      {
        start: 0,
        end: 1,
        speaker: "Interviewer",
        speakerRole: "interviewer",
        text: "Host only.",
      },
      {
        start: 1,
        end: 2,
        speaker: "Candidate",
        speakerRole: "candidate",
        text: quote + " Other notes.",
      },
    ],
  });
  const query = {
    opening,
    people: [{ id: person, interview: { id: recording.id, part: 0 } }],
    language: "en",
    question: "How did the work compare?",
    sections: { J1: 1 },
  };
  const reply = {
    subject: "A",
    source: "A3",
    quote,
    answer: "The speaker organised receipts.",
    question: "Which payment files did you verify?",
    roleQuote: duty + ".",
  };
  for (const evidenceKind of ["all", "interview"]) {
    const body = { ...query, evidenceKind };
    const original = previewEvidence(db, "lead", body, "local");
    const { id, pin } = original.sources.find((s) => s.id === "A3");
    const next = previewEvidence(
      db,
      "lead",
      { ...body, focus: { id, pin, quote } },
      "local",
    );
    const shared = evidenceKind === "all";
    const {
      input,
      instructions,
      rows: [row],
    } = await simulate(next, [reply]);
    assert.deepEqual(
      input.sources.map((s) => s.id),
      shared ? ["J1", "A3"] : ["A3"],
    );
    assert.equal(input.sources.at(-1).text, quote);
    assert.doesNotMatch(
      JSON.stringify(input),
      /Other notes|Host only|Only in the full profile|Review supplier invoices/,
    );
    assert.equal(instructions.includes("roleQuote"), shared);
    assert.equal(row.questionContext?.quote, shared ? duty : undefined);
    assert.equal(row.question.includes(duty), shared);
    for (const roleQuote of ["18 payment files", "Review supplier invoices"]) {
      const {
        rows: [rejected],
      } = await simulate(next, [{ ...reply, roleQuote }]);
      assert.equal(rejected.questionContext, undefined);
      assert.doesNotMatch(rejected.question, /payment files|supplier invoices/);
    }
    if (!shared) {
      const personal = {
        ...reply,
        question: "What did organising receipts involve?",
      };
      delete personal.roleQuote;
      assert.deepEqual((await simulate(next, [personal])).rows, [personal]);
    }
  }
});
