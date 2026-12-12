import { translate } from "./locale.mjs";
import { isCitableSpan } from "./assistant-citations.mjs";
import {
  isRestrictedAssistantText,
  matchesAssistantLanguage,
} from "./assistant-policy.mjs";

export const freeReviewInstructions = [
  "A source marked contextOnly describes the employer's role. Use it to shape a question only. Never place it in a row about an applicant. A subject A row must cite an A source even if only an application is available.",
  "Lead with the concrete fact that answers this request. Prefer one row per person. Add another only for a different point or uncertainty the recruiter actually requested. If the recruiter asks for one question per person, return one.",
  "Keep observation and follow-up short. Preserve the difference between doing work, approving it, measuring its impact, and what remains undocumented. An absent metric does not establish that the person stopped participating.",
  "Frame a question directly to the person who can answer. If the source records a limit, acknowledge it and ask how responsibilities were divided. Never ask for reasons for an event or a review step unless the source says it happened. For an open possibility, ask whether it happened first.",
  "A job title on its own gives no agreed duties. An application on its own says only that the person applied. In those cases state which scope or example the recruiter still needs, then ask one practical question. A profile is a written record, not evidence that its subject spoke those words.",
  "Choose a meaningful exact quote, including a nearby qualification if it changes the meaning. Do not reuse the same question with different wording. Use plain sentences and keep the follow-up to one point.",
  "One recorded example cannot establish an exclusive, permanent or universal division of work. If someone built a forecast and another team approved it that time, state exactly that. If no benefit or error rate was measured, say the outcome is unknown; do not infer anything about later involvement.",
  "Examples of natural follow-ups: for an agreed role with unresolved coverage, ask 'Who will decide the cover arrangement?'; for a described handover, ask 'Could you walk me through one handover?' An absent result calls for a question about available evidence, not a presumption of failure.",
  "When the record is only an application, quote its actual statement. Say only that the person applied. Frame any request for an example as conditional. Do not use the words of the brief as the applicant's experience.",
].join("\n");

// A model sometimes adds a harmless employer-requirement row next to a valid
// applicant row. Keep the authorized personal evidence and drop the extra role
// context. Fabricated quotes, missing people and cross-person references still
// go through the usual rejection path.
export function requestedFreeRows(output, input) {
  if (
    !Array.isArray(output?.rows) ||
    output.rows.length > input.subjects.length * 3
  )
    return output;
  const context = input.sources.find((s) => s.contextOnly);
  if (!context) return output;
  const rows = output.rows.filter(
    (r) =>
      !(
        r?.source === context.id &&
        input.subjects.includes(r.subject) &&
        typeof r.quote === "string" &&
        r.quote.trim() &&
        isCitableSpan(context.text, r.quote) &&
        typeof r.answer === "string" &&
        typeof r.question === "string" &&
        /employer|role|job brief|opening|僱主|職位|職務/iu.test(r.answer) &&
        !isRestrictedAssistantText(r.answer) &&
        !isRestrictedAssistantText(r.question)
      ),
  );
  return { rows };
}

const sourceNames = [
  [
    "profile",
    /^(?:profiles?|résumés?|resumes?|CVs?|candidate backgrounds?)\b|^(?:人才背景|個人檔案|履歷|簡歷)/iu,
  ],
  [
    "interview",
    /^(?:(?:interview|transcript|recording)s?(?: passages?| notes?| statements?| transcripts?)?|(?:candidate['’]s |their )?(?:own )?(?:words|statements?))\b|^(?:面試(?:原話|紀錄|記錄|逐字稿|內容)?|面談(?:原話|紀錄|記錄|逐字稿|內容)?|逐字稿|錄音|(?:候選人)?發言)/iu,
  ],
  [
    "application",
    /^applications?(?: records?| events?| history)?\b|^(?:申請紀錄|申請記錄|應徵紀錄)/iu,
  ],
];

function sourceAtStart(phrase) {
  const stripped = phrase
    .replace(
      /^(?:(?:the|a|an|their|selected|reviewed|original|written|current|candidate['’]s|applicant['’]s|own)\s+)+/iu,
      "",
    )
    .replace(/^(?:(?:已覆核|已審閱|目前|所選|原有|候選人)的?)+/u, "");
  for (const [kind, pattern] of sourceNames) {
    const match = pattern.exec(stripped);
    if (match) return { kind, rest: stripped.slice(match[0].length) };
  }
}

export function singleEvidenceKind(question) {
  // Read only the noun phrase governed by "use only". A later instruction to
  // prepare an interview question says what to do, not which records to share.
  const marker =
    /\b(?:(?:use|consult|cite|review|consider) (?:only|just|solely|exclusively)|(?:only|solely) (?:use|consult|cite|consider)|based (?:only|solely|exclusively) on|refer (?:only|exclusively) to|from(?= [^,.!?\n]{1,60}\balone\b))\s+|(?:只|僅)(?:用|以|根據|按|參考)/giu;
  for (const match of question.matchAll(marker)) {
    const preceding = question.slice(0, match.index).trimEnd();
    if (/(?:\bnot|\bnever|don['’]t|[不勿](?:要|用|應該)?)$/iu.test(preceding))
      continue;
    const wanted = new Set();
    let next = sourceAtStart(
      question.slice(match.index + match[0].length).trimStart(),
    );
    while (next) {
      wanted.add(next.kind);
      const join = /^(?:\s*(?:,?\s+and\s+|&\s*|、|和|及|與|以及)\s*)/iu.exec(
        next.rest,
      );
      next = join && sourceAtStart(next.rest.slice(join[0].length));
    }
    if (wanted.size)
      return sourceNames
        .map(([id]) => id)
        .filter((id) => wanted.has(id))
        .join("+");
  }
  return "all";
}

function meaningfulExcerpt(quote, source) {
  const words = quote.match(/[\p{L}\p{N}]+/gu) ?? [];
  const han = quote.match(/\p{Script=Han}/gu)?.length ?? 0;
  return (
    words.length >= 2 ||
    han >= 2 ||
    (quote.trim() === source.trim() && Array.from(quote.trim()).length >= 2) ||
    /^[\p{L}\p{N}-]{5,}$/u.test(quote.trim())
  );
}

const frequencies = [
  /\b(?:daily|every (?:working )?day)\b|每日|每天/iu,
  /\b(?:weekly|every week)\b|每[週周]|每星期/iu,
  /\b(?:monthly|every month)\b|每月/iu,
  /\b(?:quarterly|every quarter)\b|每季/iu,
  /\b(?:annually|yearly|every year)\b|每年/iu,
];

function frequencyFromAnotherRecord(answer, source, sources) {
  return frequencies.some(
    (frequency) =>
      frequency.test(answer) &&
      !frequency.test(source.text) &&
      sources.some(
        (other) =>
          other.id !== source.id &&
          !other.localOnly &&
          frequency.test(other.text),
      ),
  );
}

const qualifiedAccount =
  /\b(?:did not|didn['’]t|not measured|no (?:metric|measure|figure|result|schedule)|was approved by|approved it|signed off|handled the approval)\b|(?:沒有|未有|未曾|未能|未統計|並無|無權|無[^。！？]{0,8}指標)|由[^。！？]{1,20}(?:決定|簽核|批核|主講|審批)/iu;
const missingMeasurement =
  /(?:無|未有|沒有|未統計|未有統計)[^。！？]{0,12}(?:指標|數據|達標率|成效)|\b(?:did not measure|not measured|no (?:metric|figure|measurement))\b/iu;
const inferredEnd =
  /(?:不再|再無|完全停止|已移交)|\b(?:no longer|never again|stopped (?:working|participating)|handed over all)\b/iu;
const assumesDiscrepancy =
  /\b(?:when|after)\b[^?]{0,95}(?:did (?:not|n['’]t) match|failed|mismatch|discrepanc)|(?:發現差異後|發現不符後|出現失誤時)/iu;

// An outcome described inside a question can turn an unverified premise into
// something a recruiter appears to accept as fact.
const assumedOutcomes = [
  {
    question:
      /\b(?:when|after|how) you (?:successfully )?(?:retained|won back|kept) (?:the|those|these|your) (?:accounts|clients|customers)\b|(?:成功)?(?:挽留|留住|挽回)(?:這批|這些|該批|該群|了這些)?客戶(?:時|後|所用|的方法)/iu,
    evidence:
      /(?:^|[.!?]\s+|\bI (?:personally )?)(?:retained|won back|kept) (?:the |those |these |our )?(?:accounts|clients|customers)\b|(?:^|[。！？]\s*|我(?:親自)?)(?:成功)?(?:挽留|留住|挽回)(?:了)?(?:客戶|這批客戶)/iu,
  },
  {
    question:
      /\b(?:when|after|how) you (?:successfully )?(?:raised|increased|boosted|reduced|cut) (?:the |your )?(?:revenue|sales|costs|turnover|churn|errors|losses)\b|(?:成功|有效)(?:提升|增加|減低|減少)(?:營業額|銷售|成本|流失率|錯誤率)/iu,
    evidence:
      /(?:^|[.!?]\s+|\bI (?:personally )?)(?:raised|increased|boosted|reduced|cut) (?:the |our )?(?:revenue|sales|costs|turnover|churn|errors|losses)\b|(?:^|[。！？]\s*|我(?:親自)?)(?:成功)?(?:提升|增加|減低|減少)(?:了)?(?:營業額|銷售|成本|流失率|錯誤率)/iu,
  },
];

function useRecordedWords(source, language) {
  return (
    ["profile", "interview"].includes(source.kind) &&
    source.text.length <= 400 &&
    qualifiedAccount.test(source.text) &&
    matchesAssistantLanguage(source.text, language) &&
    !isRestrictedAssistantText(source.text)
  );
}

// Some records have exactly one thing to say. Keep an application or an empty
// brief factual even if the model invents experience from the employer's duties.
// A real quote is still mandatory before any saved fact can be rendered.
export function freeReviewRows(output, preview) {
  if (!Array.isArray(output?.rows)) return null;
  const rows = [];
  const questions = new Set();
  const quotedAccounts = new Set();
  const t = (key) => translate(preview.language, key);
  for (const row of output.rows) {
    const source = preview.sources.find(
      (s) => s.id === row?.source && !s.localOnly,
    );
    if (
      !source ||
      typeof row.quote !== "string" ||
      !row.quote.trim() ||
      !isCitableSpan(source.text, row.quote) ||
      !meaningfulExcerpt(row.quote, source.text) ||
      typeof row.answer !== "string" ||
      typeof row.question !== "string" ||
      isRestrictedAssistantText(row.answer) ||
      isRestrictedAssistantText(row.question)
    )
      return null;
    const key =
      row.subject + ":" + row.question.toLowerCase().replace(/[\p{P}\s]/gu, "");
    if (questions.has(key)) continue;
    questions.add(key);
    let questionContext;
    let answer = row.answer,
      question = row.question,
      quote = row.quote;
    if (source.kind === "application") {
      answer = t("申請紀錄只確認此人曾應徵。實際工作經驗仍待核實。");
      const role = preview.sources.find(
        (s) => s.kind === "opening" && !s.localOnly,
      );
      const duty = role?.text
        .split("\n")
        .slice(role.section > 0 ? 0 : 1)
        .find((line) => line.trim())
        ?.split(/(?<=[。！？])|(?<=[.!?])(?=\s|$)/u)[0]
        .trim()
        .replace(/[.!?。！？]+$/u, "");
      if (
        duty &&
        duty.length <= 150 &&
        matchesAssistantLanguage(duty, preview.language) &&
        isCitableSpan(role.text, duty)
      ) {
        question = translate(
          preview.language,
          "職位簡介提到「{duty}」。您有相關工作的例子嗎？",
          { duty },
        );
        questionContext = { source: role.id, quote: duty };
      } else {
        question = t("您有處理過類似工作的例子嗎？如有，當中哪部分由您負責？");
      }
    } else if (source.titleOnly) {
      answer = t("目前只記錄了職稱。工作範圍仍待客戶確認。");
      question = t("您希望這個職位首先交付甚麼成果？");
    } else if (useRecordedWords(source, preview.language)) {
      if (quotedAccounts.has(source.id)) continue;
      quotedAccounts.add(source.id);
      answer = quote = source.text;
      if (
        missingMeasurement.test(source.text) &&
        inferredEnd.test(row.answer + " " + question) &&
        !inferredEnd.test(source.text)
      )
        question = t(
          "工作安排改變後，哪些工作仍由您負責？如有成果紀錄，可否分享一個例子？",
        );
    } else if (
      ["profile", "interview"].includes(source.kind) &&
      frequencyFromAnotherRecord(answer, source, preview.sources)
    ) {
      answer = t("這段資料記錄了下述工作。實際執行頻率須按這項紀錄核實。");
      question = t("您多久處理一次這項工作？可用哪一項紀錄核實？");
    }
    if (
      source.kind !== "application" &&
      assumesDiscrepancy.test(question) &&
      !/mismatch|did not match|failed|發現差異|發現不符|出現失誤/iu.test(
        source.text,
      )
    )
      question = t("您在核對時有發現不一致的地方嗎？如有，當時怎樣跟進？");
    if (
      ["profile", "interview"].includes(source.kind) &&
      assumedOutcomes.some(
        (outcome) =>
          outcome.question.test(question) &&
          !outcome.evidence.test(source.text),
      )
    ) {
      question = t("按這段紀錄，您親自負責哪部分？有甚麼結果可以核實？");
    }
    if (preview.language === "zh-HK") {
      if (answer !== quote) answer = tidyRecruiterChinese(answer, source.text);
      question = tidyRecruiterChinese(question, source.text);
    }
    if (questionContext && !question.includes(questionContext.quote))
      return null;
    rows.push({
      subject: row.subject,
      source: row.source,
      quote,
      answer,
      question,
      ...(questionContext && { questionContext }),
    });
  }
  return { rows };
}

function tidyRecruiterChinese(text, original) {
  return text
    .split(/(「[^」]*」|“[^”]*”|"[^"]*")/gu)
    .map((part, index) => {
      if (index % 2 === 1) return part;
      let result = part
        .replace(/\s*\bdiscrepancies\b\s*/giu, "差異")
        .replace(
          /(\p{Script=Han})\s*prepared\s*(?=\p{Script=Han})/giu,
          "$1準備的",
        );
      if (/head office/iu.test(original) && !/\bbank\b|銀行/iu.test(original))
        result = result.replaceAll("總行", "總部");
      return result;
    })
    .join("");
}
