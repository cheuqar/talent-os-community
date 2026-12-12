import { test } from "node:test";
import assert from "node:assert/strict";
import { freeReviewRows } from "../lib/assistant-free.mjs";
import { matchesAssistantLanguage } from "../lib/assistant-policy.mjs";

const role = {
  id: "J1",
  kind: "opening",
  text: "Check the warehouse ledger every day.",
};
const profile = {
  id: "A1",
  kind: "profile",
  text: "Checked the exception file for two depots. The schedule is unspecified.",
};
const row = {
  subject: "A",
  source: "A1",
  quote: "Checked the exception file",
  answer: "The profile shows they checked the exception file daily.",
  question: "Who checked the daily file?",
};
test("a job's frequency cannot silently become an applicant's experience", () => {
  const r = freeReviewRows(
    { rows: [row] },
    { language: "en", sources: [role, profile] },
  );
  assert.doesNotMatch(r.rows[0].answer, /daily/);
  assert.match(r.rows[0].question, /How often/);
  assert.equal(r.rows[0].quote, row.quote);
  const supported = {
    ...row,
    answer: "The profile records daily checking at two depots.",
  };
  assert.equal(
    freeReviewRows(
      { rows: [supported] },
      {
        language: "en",
        sources: [role, { ...profile, text: profile.text + " Checked daily." }],
      },
    ).rows[0].answer,
    supported.answer,
  );
});
test("an application alone leads to a conditional example and title-only records elicit scope", () => {
  const app = { id: "A1", kind: "application", text: "This person applied." };
  const result = freeReviewRows(
    {
      rows: [
        {
          ...row,
          quote: app.text,
          answer: "The person approved a daily ledger.",
          question: "What approval procedure did you follow?",
        },
      ],
    },
    { language: "en", sources: [role, app] },
  );
  assert.match(result.rows[0].answer, /confirms that this person applied/);
  assert.match(result.rows[0].question, /If so/);
  const title = {
    id: "J1",
    kind: "opening",
    titleOnly: true,
    text: "Exhibition assistant",
  };
  const roleRow = {
    subject: "J",
    source: "J1",
    quote: title.text,
    answer: "They will manage travel.",
    question: "What deliverable should come first?",
  };
  assert.match(
    freeReviewRows(
      { rows: [roleRow, roleRow] },
      { language: "en", sources: [title] },
    ).rows[0].answer,
    /Only the job title is recorded/,
  );
  assert.equal(
    freeReviewRows(
      { rows: [roleRow, roleRow] },
      { language: "en", sources: [title] },
    ).rows.length,
    1,
  );
  assert.equal(
    freeReviewRows(
      { rows: [{ ...roleRow, quote: "a" }] },
      { language: "en", sources: [title] },
    ),
    null,
  );
});
test("generated prose follows the selected language and preserves foreign-language quotations", () => {
  assert.equal(matchesAssistantLanguage("您希望如何跟進？", "en"), false);
  assert.equal(
    matchesAssistantLanguage("What support would be useful?", "zh-HK"),
    false,
  );
  assert.equal(
    matchesAssistantLanguage("What did “每週盤點” involve?", "en"),
    true,
  );
  assert.equal(
    matchesAssistantLanguage("您怎樣核對 SQL 匯出的資料？", "zh-HK"),
    true,
  );
  assert.equal(
    matchesAssistantLanguage("English計劃已經改了嗎？", "en"),
    false,
  );
});

test("an application cannot establish the premise of a follow-up in either language", () => {
  const app = { id: "A1", kind: "application", text: "This person applied." };
  for (const [language, leading, expected] of [
    [
      "en",
      "Could you describe the logistics team you managed?",
      /Have you done comparable work\?/,
    ],
    ["zh-HK", "可否分享你成功挽留這批客戶時用過的方法？", /您有處理過類似工作/],
  ]) {
    const result = freeReviewRows(
      {
        rows: [
          {
            ...row,
            quote: app.text,
            answer: "The person applied.",
            question: leading,
          },
        ],
      },
      { language, sources: [app] },
    );
    assert.match(result.rows[0].question, expected);
  }
});

test("a question about a profile cannot presume an undocumented customer outcome", () => {
  const source = {
    id: "A1",
    kind: "profile",
    text: "Compiled a list of customer feedback.",
  };
  const generated = {
    ...row,
    quote: source.text,
    answer: source.text,
    question: "What did you do after you retained the clients?",
  };
  const get = (s) =>
    freeReviewRows({ rows: [generated] }, { language: "en", sources: [s] })
      .rows[0];
  assert.match(get(source).question, /What outcome, if any/);
  assert.match(
    get({ ...source, text: source.text + " Our team retained the clients." })
      .question,
    /What outcome, if any/,
  );
  assert.equal(
    get({ ...source, text: source.text + " I retained the clients." }).question,
    generated.question,
  );
});

test("an application question links the exact employer wording separately and ignores model-supplied context", () => {
  const app = { id: "A1", kind: "application", text: "The person applied." };
  const fake = {
    ...row,
    question: "Will you give an example?",
    quote: app.text,
    questionContext: { source: "B9", quote: "forged context" },
  };
  for (const [language, duty] of [
    ["en", "Reconcile shipment manifests"],
    ["zh-HK", "核對運貨單據"],
  ]) {
    const full = {
      id: "J1",
      kind: "opening",
      text: "Dispatch desk\n" + duty + "。",
    };
    const result = (sources) =>
      freeReviewRows({ rows: [fake] }, { language, sources }).rows[0];
    assert.deepEqual(result([app, full]).questionContext, {
      source: "J1",
      quote: duty,
    });
    assert.ok(result([app, full]).question.includes(duty));
    for (const scope of [[app], [app, { ...full, localOnly: true }]]) {
      assert.equal(result(scope).questionContext, undefined);
      assert.ok(!result(scope).question.includes(duty));
    }
  }
});

test("a discrepancy written in the job brief stays a conditional employer prompt for an applicant", () => {
  const app = { id: "A1", kind: "application", text: "The person applied." };
  const prior = {
    ...row,
    quote: app.text,
    question: "Which examples can you share?",
  };
  for (const [language, duty, expected] of [
    [
      "en",
      "Notify finance when mismatches appear on receipt totals",
      /Have you done comparable work/,
    ],
    ["zh-HK", "發現差異後請將單據交給會計部", /您有相關工作的例子嗎/],
  ]) {
    const r = freeReviewRows(
      { rows: [prior] },
      {
        language,
        sources: [
          app,
          {
            id: "J1",
            kind: "opening",
            text: "Operations clerk\n" + duty + "。",
          },
        ],
      },
    ).rows[0];
    assert.match(r.question, expected);
    assert.equal(r.questionContext.quote, duty);
    assert.ok(r.question.includes(r.questionContext.quote));
  }
});
