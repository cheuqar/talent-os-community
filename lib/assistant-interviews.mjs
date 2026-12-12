import { translate } from "./locale.mjs";
import { isCitableSpan } from "./assistant-citations.mjs";
import { isRestrictedAssistantText } from "./assistant-policy.mjs";
import { requireThat as check } from "./store.mjs";
import { isInterviewWorkflow } from "./assistant-workflows.mjs";

// Rebuild the authorised list from the immutable passage on every request.
// Canonicalise it in source order so a checkbox never renumbers a citation.
export function selectInterviewTurns(sources, workflow, requested) {
  const available = sources.filter(
    (s) => s.kind === "interview" && s.speaker === "candidate",
  );
  const eligible = isInterviewWorkflow(workflow) && available.length > 0;
  if (requested !== undefined)
    check(
      eligible &&
        Array.isArray(requested) &&
        new Set(requested).size === requested.length &&
        requested.every((id) => available.some((s) => s.id === id)),
      "請只選擇本節已確認的候選人發言。",
      422,
    );
  if (!eligible) return;
  const selected = [];
  for (const source of available) {
    if (requested === undefined || requested.includes(source.id))
      selected.push(source.id);
    else source.omitted = true;
  }
  return selected;
}

// Match whole short replies only. Keep substantive statements such as “No,
// another team approved it” available for the recruiter's own review.
const shortReply = (text) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\p{P}\p{S}\s]/gu, "");
const acknowledgements = new Set(
  [
    "",
    "hello",
    "good morning",
    "good afternoon",
    "good evening",
    "hi",
    "thank you",
    "thanks",
    "yes",
    "no",
    "ok",
    "okay",
    "yes please",
    "no thanks",
    "not yet",
    "maybe",
    "sure",
    "not sure",
    "I'm not sure",
    "I am not sure",
    "I don't know",
    "I do not know",
    "早晨",
    "你好",
    "多謝",
    "謝謝",
    "唔該",
    "好",
    "好呀",
    "係",
    "係呀",
    "唔係",
    "是",
    "不是",
    "唔知",
    "我唔知",
    "我唔清楚",
    "唔清楚",
    "不知道",
    "我不知道",
    "不清楚",
    "我不清楚",
  ].map(shortReply),
);

export function needsInterviewContext(sources) {
  return (
    sources.length > 0 &&
    sources.every(
      (s) => s.kind === "interview" && acknowledgements.has(shortReply(s.text)),
    )
  );
}

// A model may type an ASCII apostrophe for a curly one. Only accept a
// uniquely aligned span, then use the original characters for display and
// for the final exact-source validation. Never search across two turns.
function originalSpan(source, proposed) {
  if (!proposed) return;
  if (isCitableSpan(source, proposed)) return proposed;
  const key = source.replaceAll("’", "'");
  const match = proposed.replaceAll("’", "'");
  const at = key.indexOf(match);
  if (at >= 0 && at === key.lastIndexOf(match) && isCitableSpan(key, match))
    return source.slice(at, at + proposed.length);
}

// Ask the model which evidence and line of enquiry matter. Build the final
// question from an exact phrase in that same source. This keeps a neighbouring
// speaker's facts or a requirement from becoming part of a candidate's account.
const probes = {
  ownership: {
    opening: "開始前，你會先釐清哪些人負責甚麼決定？",
    evidence: "當中有哪些部分是你親自負責的？",
    cue: "分清楚個人職責和其他人的工作。",
  },
  method: {
    opening: "假如由你接手，你會按甚麼步驟進行？",
    evidence: "可否舉一個具體例子，按次序說明當時的做法？",
    cue: "留意實際步驟、使用的工具和先後次序。",
  },
  checks: {
    opening: "你會如何核對工作是否符合要求？",
    evidence: "當時有甚麼核對方法可供你使用？",
    cue: "留意核對依據，以及如何發現和處理差異。",
  },
  decision: {
    opening: "如果有幾項工作同樣緊急，你會如何決定先後次序？",
    evidence: "當中有哪些決定由你作出，依據是甚麼？",
    cue: "留意有哪些可行選擇，以及作決定的依據。",
  },
  handoff: {
    opening: "假如需要交給同事跟進，你會提供甚麼資料？",
    evidence: "如果當時需要交接，你會怎樣向接手的人交代？",
    cue: "聽清楚向誰交接、傳達了甚麼，以及下一步由誰負責。",
  },
  exception: {
    opening: "甚麼情況會令你決定找其他人一起處理？",
    evidence: "在這種情況下，你會如何判斷是否需要其他人協助？",
    cue: "留意如何發現異常，以及何時需要尋求協助。",
  },
  outcome: {
    opening: "你會如何判斷處理方法是否有效？",
    evidence: "當時有哪些結果可以核實？",
    cue: "分清楚哪些結果有紀錄支持，哪些仍待核實。",
  },
  limits: {
    opening: "在接手之前，你想先查明哪些資料？",
    evidence: "哪些細節是你可以親自確認的，哪些超出你的職責範圍？",
    cue: "留意對方直接掌握的資料，以及需要向其他人查證的部分。",
  },
  clarify: {
    opening: "哪一點需要先釐清，才可以着手處理？",
    evidence: "這一點怎樣記錄才最準確？",
    cue: "核對修正後的說法，分清已確認和仍有疑問的部分。",
  },
  example: {
    opening: "過往哪一次工作經驗最能說明你會如何應付這個要求？",
    evidence: "可否舉一個具體的工作例子？",
    cue: "留意當時的情況、個人行動和可以核對的細節。",
  },
};

// Repeated limits often concern different things. Ask about direct knowledge,
// possible ways to check and remaining uncertainty in that order.
const boundaries = [
  probes.limits,
  {
    evidence: "如果想核實這一點，可以參考哪些紀錄？",
    cue: "留意是否有可供核對的紀錄，以及誰有權查閱。",
  },
  {
    evidence: "目前還有哪部分未能確定？",
    cue: "記下仍待確認的部分，避免把估計當成事實。",
  },
];

const sharedWork = {
  evidence: "當時哪些步驟由你親自處理，如有覆核，又由誰負責？",
  cue: "留意對方親自處理的步驟、交接的安排，以及誰核實工作已完成。",
};

function probeQuestion(language, source, topic, probe) {
  const introduction = source.titleOnly
    ? "職稱提到「{topic}」。"
    : source.kind === "opening"
      ? "職位要求提到「{topic}」。"
      : source.kind === "profile"
        ? "履歷提到「{topic}」。"
        : "你提到「{topic}」。";
  const wording = source.kind === "opening" ? probe.opening : probe.evidence;
  return (
    translate(language, introduction, { topic }) + translate(language, wording)
  );
}

export function interviewInstructions(workflow, focused) {
  const prep = workflow === "interview-prep";
  return [
    'You select passages for a recruiter. Produce JSON only: {"rows":[{"subject":"","source":"","quote":"","topic":"","focus":""}]}. Do not write the resulting question. The application uses your exact quote, literal topic and focus code.',
    prep
      ? "Plan an interview with one person. Select one job activity in the opening for a practical scenario, then specific recorded experience in the profile or interview. Use a job requirement only for the scenario, never as evidence about a person."
      : "Debrief one interview. Pick substantive actions, uncertainties and boundaries of responsibility in time order. If the speaker corrects a point, prefer the correction over the earlier claim. Do not assume a team result is a personal action.",
    focused
      ? "Choose exactly one row from the supplied excerpt that investigates the recruiter's follow-up."
      : "Choose one to three distinct rows in total. Include each requested subject. Include at least one interview turn if present. Never use the same interview source twice. Do not fill the quota. Pick only useful work details. Omit greetings and repeated points. If a speaker contrasts their own action with another person's action, generally probe their own activity. Focus on a gap, not what was already answered.",
    "Use method, checks or exception for a role scenario. Use example for a title alone or a profile without a concrete example. Use limits for absent information or work handled by others. Use clarify for a correction. Never select a handover or escalation question for an unknown outcome. Pick the most relevant code per row. ownership = personal responsibilities, method = steps, checks = verification, decision = choice, handoff = information shared, exception = escalation, outcome = measured result, limits = denial or someone else's role, clarify = correction or ambiguity, example = request an example. Choose an open detail. ",
    "EXACT COPY RULES. Each row has only subject, source, quote, topic and focus. Copy without paraphrasing. Use a requested subject ID and a supplied source ID starting with that subject. Copy a continuous excerpt of up to 400 characters into quote, preserving any qualification.",
    "For topic, select a SHORT RUN OF EXACT CHARACTERS inside quote. No labels, summaries, translations or substitutions. Prefer a concrete task, record or process with its object, typically two to five words. Never use an isolated verb, pronoun, vague time reference, greeting or trailing punctuation. Copy every apostrophe, article, space and number. Each row MUST satisfy source.text.includes(quote) and quote.includes(topic).",
    "Example: from 'I put a mark on the cartons before loading' you can copy 'mark on the cartons'. Both 'carton marking' and the vague verb 'put' would be invalid. Extract words from the real source only. Recheck both literal matches before replying.",
  ].join("\n");
}

const barePronoun =
  /^(?:i|me|my|mine|myself|we|our|ours|us|ourselves|you|your|yours|yourself|he|him|his|she|her|hers|they|them|their|theirs|it|its|itself|this|that|these|those|[我你他她佢它您](?:哋|們|自己)?|自己|本人|呢個|嗰個|這個|那個|此事)$/iu;

// A literal topic can omit the negation in “I did not approve the report”.
// Ask about the boundary instead of assuming the person performed the work.
const denial =
  /\b(?:not(?! only\b)|never|cannot|no (?:role|involvement|access|authority|experience)|[a-z]+n['’]t)\b|冇|沒有|沒(?:有|做|參與|批准)|並非|從未|未曾|未有|未能|無權|無法|唔(?:係|識|清楚|知道|負責|記得)|不(?:是|曾|知道|清楚|負責|參與|能|確定|記得)/iu;

export function deniedActivity(text, topic) {
  if (!denial.test(text)) return false;
  const clauses = text
    .split(
      /[。！？!?;；]|\.(?=\s|$)|\b(?:but|however|whereas)\b|但係|但是|不過|然而/iu,
    )
    .filter((clause) => clause.includes(topic));
  return !clauses.length || clauses.some((clause) => denial.test(clause));
}

// A short reviewed turn can contain both a personal action and a handover.
// Validate every proposed phrase first, then keep one question and one
// citation for that turn. Never combine evidence from different speakers,
// timestamps or non-overlapping excerpts of a long statement.
function combineTurn(items) {
  if (items.length === 1) return items[0];
  const first = items[0];
  if (items.some((item) => item.quote !== first.quote)) return;
  const correction = items.find((item) => item.focus === "clarify");
  if (correction) return correction;
  const boundary = items.find((item) =>
    ["limits", "ownership", "handoff"].includes(item.focus),
  );
  const activity = items.find((item) =>
    ["method", "checks", "example"].includes(item.focus),
  );
  if (activity && boundary) return { ...activity, sharedWork: true };
  return boundary || first;
}

export function interviewRows(
  reply,
  input,
  language,
  focused,
  limited = false,
) {
  const rows = reply?.rows;
  if (!Array.isArray(rows) || !rows.length || rows.length > 3) return;
  const ordered = new Map(input.sources.map((s, i) => [s.id, { ...s, i }]));
  const topics = new Set();
  const turns = new Map();
  const selections = [];
  const result = [];
  let boundary = 0;
  const position = (row) => ordered.get(row?.source)?.i ?? Infinity;
  for (const row of [...rows].sort((a, b) => position(a) - position(b))) {
    const source = ordered.get(row?.source);
    if (
      !source ||
      (focused && source.id !== focused) ||
      row.subject !== source.id[0] ||
      typeof row.focus !== "string" ||
      !Object.hasOwn(probes, row.focus) ||
      typeof row.quote !== "string" ||
      typeof row.topic !== "string" ||
      Object.keys(row).some(
        (key) =>
          !["subject", "source", "quote", "topic", "focus"].includes(key),
      )
    )
      return;
    const excerpt = originalSpan(source.text, row.quote.trim());
    // A copied sentence may include its final stop. Keep the full sentence in
    // the citation and use only its exact words inside the spoken question.
    const topic =
      excerpt &&
      originalSpan(excerpt, row.topic.trim())
        ?.replace(/[。！？.!?，,]+$/u, "")
        .trim();
    const topicKey = source.id + ":" + topic;
    if (
      !topic ||
      !isCitableSpan(excerpt, topic) ||
      (topic !== "IT" && barePronoun.test(shortReply(topic))) ||
      acknowledgements.has(shortReply(topic)) ||
      topic.length > 100 ||
      /[\n\r?？!！。]/u.test(topic) ||
      excerpt.length > 400 ||
      topics.has(topicKey) ||
      isRestrictedAssistantText(topic) ||
      /https?:\/\/|\b[JAB]\d+\b/iu.test(topic)
    )
      return;
    topics.add(topicKey);
    const limit =
      source.kind !== "opening" &&
      (limited || deniedActivity(source.text, topic));
    const focus = limit && row.focus !== "clarify" ? "limits" : row.focus;
    // A short personal account may name who signed, presented or approved the
    // work after describing the applicant's part. Keep that qualification.
    const quote =
      (source.kind === "interview" ||
        (source.kind === "profile" && !isRestrictedAssistantText(source.text))) &&
      source.text.length <= 400
        ? source.text
        : excerpt;
    const selection = { source, topic, quote, focus };
    if (source.kind !== "interview") {
      selections.push([selection]);
      continue;
    }
    if (!turns.has(source.id)) {
      const group = [];
      turns.set(source.id, group);
      selections.push(group);
    }
    turns.get(source.id).push(selection);
  }
  if (focused && selections.length !== 1) return;
  for (const group of selections) {
    const item = combineTurn(group);
    if (!item) return;
    const { source, topic, quote, focus } = item;
    const probe = item.sharedWork
      ? sharedWork
      : source.kind === "interview" && focus === "limits"
        ? boundaries[boundary++]
        : probes[focus];
    result.push({
      subject: source.id[0],
      source: source.id,
      quote,
      question: probeQuestion(language, source, topic, probe),
      answer: translate(language, probe.cue),
    });
  }
  if (input.sources.some((s) => s.kind === "interview") && !turns.size) return;
  return { rows: result };
}
