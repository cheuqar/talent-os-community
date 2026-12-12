import { translate } from "./locale.mjs";
import {
  completeBoundary,
  completeExcerpt,
  isCitableSpan,
} from "./assistant-citations.mjs";
import { requireThat as check } from "./store.mjs";
import { counts } from "./timeline.mjs";

const openingStatus = {
  active: "職位現時開放招聘。",
  paused: "職位現時暫停招聘。",
  closed: "職位已經結束招聘。",
  archived: "職位已經封存。",
};
const capacity = {
  fixed:
    "固定招聘目標為 {target} 個席位。可用 {available} 個、暫緩 {held} 個、待到職 {reserved} 個、已到職 {filled} 個。",
  single:
    "固定招聘目標為一個席位。可用 {available} 個、暫緩 {held} 個、待到職 {reserved} 個、已到職 {filled} 個。",
  unknown:
    "招聘人數尚待確定。現有紀錄顯示 {reserved} 人待到職、{filled} 人已到職。",
  rolling:
    "這是持續招聘的職位。現有紀錄顯示 {reserved} 人待到職、{filled} 人已到職。",
};
const placementDates = {
  pending: "預計到職日期為 {planned}，實際到職仍待確認。",
  filled: "已確認實際到職日期為 {actual}。原定到職日期為 {planned}。",
  failed: "原定到職日期為 {planned}。系統於 {ended} 登記未有到職。",
  departed: "已確認於 {actual} 到職，並於 {ended} 離職。",
};

const openingCues = {
  active: "哪些工作需要優先補人？",
  paused: "在我們恢復物色人選之前，您希望先解決哪件事？",
  closed: "這次招聘結束後，還有哪項交接需要我們協助？",
  archived: "這個職位已封存。您希望回顧哪一部分？",
};
const placementCues = {
  candidate: {
    pending: "您已經到職了嗎？如時間有變，我們應按哪個日期跟進？",
    filled: "您到職後，暫時有甚麼需要我們協助？",
    failed: "這次未有按計劃到職，您希望我們怎樣跟進？",
    departed: "這次任職已經結束，您希望我們下一步怎樣協助您？",
  },
  client: {
    pending: "這位同事已經到職了嗎？如時間有變，我們應按哪個日期跟進？",
    filled: "這位同事到職後，您希望我們協助跟進甚麼？",
    failed: "這次未有按計劃到職，您希望怎樣安排這個職位的下一步？",
    departed: "這次任職結束後，您希望怎樣處理交接或人手安排？",
  },
};

// The task contains only contact and placement milestones. These options give
// the model useful choices without inviting it to invent a name or an outcome.
const checkInQuestions = {
  "contact-time": "甚麼時間方便我們再和您聯絡？",
  "contact-method": "您希望我們用甚麼方式向您更新進度？",
  "include-colleague": "下一次更新時，您想我們也知會哪位同事？",
  "start-arrangements": "就到職安排而言，還有哪件事需要我們協助？",
  "timing-change": "如到職時間有變，我們應在甚麼時候再和您確認？",
  "settling-in": "入職安排中，哪項支援會最有幫助？",
  "first-week-contact": "入職初期如有問題，您希望由誰負責聯絡？",
  "future-contact": "您希望我們何時再與您商量下一步？",
  handover: "還有哪些交接事項需要我們協調？",
  "next-priority": "您希望我們下一步優先處理哪件事？",
  "resume-decision": "哪位同事可以確認甚麼時候恢復招聘？",
  "pause-review": "我們應在甚麼時候再檢視暫停招聘的安排？",
  "review-demand": "您希望我們何時再檢視下一輪的人手需求？",
  "sourcing-cadence": "您希望我們相隔多久提交一批合適的履歷？",
  "headcount-owner": "由哪位同事確認最終的人手需求最合適？",
  "first-deliverable": "新同事入職首月，您最希望見到哪項工作成果？",
  "seat-release": "要釋出暫緩的名額，還需要甚麼決定？",
  "start-contingency": "如果待到職安排有變，您希望先怎樣處理？",
  "action-owner": "我們應和誰協調這項行動？",
  "action-complete": "我們應如何確認這項行動已經完成？",
  "action-date": "您希望我們何時再確認這項行動的進度？",
};
const placementOptions = {
  pending: ["start-arrangements", "timing-change"],
  filled: ["settling-in", "first-week-contact"],
  failed: ["next-priority", "future-contact"],
  departed: ["handover", "future-contact", "next-priority"],
};

// The caller supplies the opening authorized for this session and its current
// effective state. Project only the facts needed for the selected conversation.
export function operationalEvidence({
  role,
  state,
  briefFields,
  workflow,
  taskId,
  language,
}) {
  const t = (key, values) => translate(language, key, values);
  if (workflow === "client-intake") {
    const link = { view: "opening", params: { id: role.id, tab: "capacity" } };
    const nextAction = briefFields.nextAction?.trim();
    const seats = counts(state);
    let capacityOptions;
    if (state.status === "paused")
      capacityOptions = ["resume-decision", "pause-review"];
    else if (state.status !== "active")
      capacityOptions = ["handover", "review-demand"];
    else if (state.mode === "rolling")
      capacityOptions = ["sourcing-cadence", "next-priority"];
    else if (state.mode === "unknown")
      capacityOptions = ["headcount-owner", "review-demand"];
    else
      capacityOptions = [
        ...(seats.available ? ["first-deliverable"] : ["review-demand"]),
        ...(seats.held ? ["seat-release"] : []),
        ...(seats.reserved ? ["start-contingency"] : []),
      ];
    const capacityCue =
      state.status === "active" && state.mode === "fixed" && !seats.available
        ? "現時未有可用名額。您希望先檢視哪項安排？"
        : openingCues[state.status];
    const plan = [
      nextAction
        ? t("團隊記錄的下一步\n{action}", { action: nextAction })
        : t("團隊尚未記錄下一步。"),
      briefFields.deadline
        ? t("團隊的行動目標日期為 {date}。", { date: briefFields.deadline })
        : t("團隊尚未記錄行動日期。"),
    ];
    return {
      briefCue: !briefFields.brief?.trim()
        ? t("目前只記錄了職稱。工作範圍仍待客戶確認。")
        : state.status === "paused"
          ? t("招聘暫停期間，職位簡介中有哪項職責需要再釐清？")
          : state.status === "closed" || state.status === "archived"
            ? t("回顧這份職位簡介，有哪項職責需要記錄在交接資料？")
            : undefined,
      question: t(
        "請用職位簡介、現有名額和團隊下一步，準備一份簡短的客戶會議議程，指出優先釐清的事。",
      ),
      sources: [
        {
          id: "J2",
          kind: "mandate",
          label: t("招聘名額紀錄"),
          text: [
            t(openingStatus[state.status]),
            t(
              capacity[
                state.mode === "fixed" && seats.target === 1
                  ? "single"
                  : state.mode
              ],
              seats,
            ),
          ].join(" "),
          conversationCue: t(capacityCue),
          questionOptions: capacityOptions,
          link,
        },
        {
          id: "J3",
          kind: "mandate",
          label: t("團隊下一步"),
          text: plan.join("\n"),
          conversationCue: t(
            nextAction
              ? "要完成這項行動，您需要我們先提供甚麼？"
              : "由誰負責下一步？我們何時再確認進度？",
          ),
          questionOptions: nextAction
            ? [
                "action-owner",
                ...(briefFields.deadline
                  ? ["action-complete"]
                  : ["action-date"]),
              ]
            : ["next-priority", "action-owner"],
          link,
        },
      ],
    };
  }
  check(workflow === "placement-check-in", "不明操作。", 422);
  check(
    typeof taskId === "string" && taskId.length > 0 && taskId.length < 256,
    "請先選擇一項尚未完成的跟進。",
    422,
  );
  check(Object.hasOwn(state.tasks, taskId), "找不到這項跟進。", 404);
  const task = state.tasks[taskId];
  check(!task.done, "這項跟進已完成，請選擇仍需跟進的項目。", 409);
  const placement = state.placements[task.placement];
  const link = { view: "followup", params: { id: role.id, task: taskId } };
  const who =
    task.party === "client"
      ? "這是尚未完成的客戶跟進，日期為 {date}。"
      : "這是尚未完成的候選人跟進，日期為 {date}。";
  return {
    question: t(
      "請根據指定跟進及安置紀錄，為這次通話準備開場問題，以及需要核實的下一步。",
    ),
    sources: [
      {
        id: "J1",
        kind: "check-in",
        label: t("這項跟進"),
        text: t(who, { date: task.due }),
        conversationCue: t("今次通話後，您希望我們怎樣與您跟進？"),
        questionOptions:
          task.party === "client"
            ? ["contact-time", "contact-method", "include-colleague"]
            : ["contact-time", "contact-method"],
        link,
      },
      {
        id: "J2",
        kind: "check-in",
        label: t("安置日期紀錄"),
        text: t(placementDates[placement.state], placement),
        conversationCue: t(placementCues[task.party][placement.state]),
        questionOptions: placementOptions[placement.state],
        link: { view: "opening", params: { id: role.id, tab: "work" } },
      },
    ],
  };
}

export function operationsInstructions(workflow) {
  if (workflow === "client-intake") {
    return "On the employer brief, write a single short question a recruiter can ask the client about one concrete responsibility. Keep any number, version or unit exactly as it appears in the chosen passage. If it appears only in a different passage, ask about the decision without repeating that number. Agency mandate records use a different format. For every source with questionOptions, choose one of those keys as its probe. The app supplies its words; return no question for that row. For paused recruiting choose a reopening decision or review. For ongoing hiring consider sourcing cadence. An agency due date is a team action date. A redacted document has identifying details removed.";
  }
  if (workflow === "placement-check-in") {
    return "Choose the most useful follow-up topic for the requested contact and recorded placement. Use the recruiter's question to decide between the options specific to each source. The app supplies the verified record and speaks the chosen question in the recruiter's language. J denotes a job record, never a person's name. Choose only an exact key in that source's questionOptions.";
  }
  return "";
}

// Give the model stable references for the material already in the preview.
// The app resolves a selected reference to an actual substring of that record.
function passages(text) {
  const result = [];
  for (const original of text.split(/\n|(?<=[。！？])|(?<=[.!?])(?=\s|$)/u)) {
    const phrase = original.trim();
    for (let start = 0; start < phrase.length; ) {
      let end = Math.min(start + 350, phrase.length);
      if (end < phrase.length) {
        const gap = phrase.lastIndexOf(" ", end);
        end = gap > start + 225 ? gap : completeBoundary(phrase, start, end);
      }
      const excerpt = completeExcerpt(phrase, start, end).trim();
      if (excerpt) result.push(excerpt);
      start = end;
    }
  }
  return result;
}

function passageReference(reference, text, question = "") {
  let index = reference;
  if (typeof reference === "string") {
    const match = /^\[([1-9]\d*)\]$|^([1-9]\d*)$/u.exec(reference);
    index = match && Number(match[1] ?? match[2]);
  }
  if (!Number.isSafeInteger(index) || index < 1) return null;
  const parts = passages(text);
  const chosen = parts[index - 1];
  if (!chosen || !question) return chosen;
  const requested = numbersIn(question);
  const recorded = new Set(numbersIn(chosen));
  if (requested.every((number) => recorded.has(number))) return chosen;
  // An explicit comparison can depend on the sentence immediately before or
  // after the one the model selected. Cite the whole original span when only
  // one neighbouring sentence completes the figures in that comparison.
  if (
    !requested.some((number) => recorded.has(number)) ||
    !/\b(?:compar\w*|between|from|migration|upgrade|prior|previous|retired|transition|formerly|changed)\b|比較|相差|遷移|升級|舊版|從.+到|由.+至/iu.test(
      question,
    )
  )
    return null;
  let cursor = 0;
  const offsets = parts.map((part) => {
    const at = text.indexOf(part, cursor);
    cursor = at + part.length;
    return { start: at, end: cursor };
  });
  const matches = [];
  for (const neighbour of [index - 2, index]) {
    if (!offsets[neighbour]) continue;
    const first = offsets[Math.min(index - 1, neighbour)];
    const last = offsets[Math.max(index - 1, neighbour)];
    if (!/^[^\S\r\n]*$/u.test(text.slice(first.end, last.start))) continue;
    const span = text.slice(first.start, last.end);
    if (span.length > 400) continue;
    const values = new Set(numbersIn(span));
    if (requested.every((value) => values.has(value))) matches.push(span);
  }
  return matches.length === 1 ? matches[0] : null;
}

function numbersIn(text) {
  const digits = {
    零: 0,
    〇: 0,
    一: 1,
    二: 2,
    兩: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
  };
  const value = text
    .normalize("NFKC")
    .replace(/百分之\s*(\d+(?:\.\d+)?)/gu, "$1%")
    .replace(/(\d+(?:\.\d+)?)\s*(?:per\s*cent|percent)\b/giu, "$1%")
    .replace(
      /百分之([零〇一二兩三四五六七八九十百千]+)(?:[點点]([零〇一二兩三四五六七八九]+))?/gu,
      (_, whole, decimal) => {
        let sum = 0,
          current = 0;
        for (const char of whole) {
          if (Object.hasOwn(digits, char))
            current = current * 10 + digits[char];
          else {
            sum += (current || 1) * { 十: 10, 百: 100, 千: 1000 }[char];
            current = 0;
          }
        }
        const fraction = decimal
          ? "." + Array.from(decimal, (n) => digits[n]).join("")
          : "";
        return String(sum + current) + fraction + "%";
      },
    );
  return value.match(/\d+(?:[.,:/-]\d+)*(?:[%‰])?/gu) ?? [];
}

export function intakeResponseExample(sources) {
  return JSON.stringify({
    rows: sources.map((s) => ({
      subject: "J",
      source: s.id,
      part: 1,
      ...(s.questionOptions
        ? { probe: "<choose a key from this source's questionOptions>" }
        : { question: "<one question to the client>" }),
    })),
  });
}

export function intakeModelInput(input) {
  return {
    ...input,
    sources: input.sources.map((s) => ({
      ...s,
      text: passages(s.text)
        .map((part, index) => "[" + (index + 1) + "] " + part)
        .join("\n"),
    })),
  };
}

// Use the verified record for the factual part of the call sheet. Qwen supplies
// the excerpt and next question. A factual summary returned by a model is never
// allowed to replace a stored staffing target, date, or placement outcome.
export function operationalRows(output, preview) {
  const sources = preview.sources.filter((source) => !source.localOnly);
  if (!Array.isArray(output?.rows) || output.rows.length !== sources.length)
    return null;
  if (new Set(output.rows.map((r) => r?.source)).size !== sources.length)
    return null;
  const rows = [];
  for (const r of output.rows) {
    const source = sources.find((s) => s.id === r?.source);
    if (!source || r.subject !== "J") return null;
    if (source.questionOptions) {
      if (
        !source.questionOptions?.includes(r.probe) ||
        !Object.hasOwn(checkInQuestions, r.probe)
      )
        return null;
      const quote =
        source.text.length <= 400
          ? source.text
          : passageReference(r.part, source.text);
      if (typeof quote !== "string" || !quote.trim()) return null;
      rows.push({
        subject: "J",
        source: source.id,
        quote,
        answer: source.conversationCue,
        question: translate(preview.language, checkInQuestions[r.probe]),
      });
      continue;
    }
    if (typeof r.question !== "string") return null;
    const original =
      preview.workflow === "client-intake"
        ? passageReference(r.part, source.text)
        : r.quote;
    const selected =
      preview.workflow === "client-intake"
        ? passageReference(r.part, source.text, r.question)
        : r.quote;
    if (
      typeof selected !== "string" ||
      !selected.trim() ||
      selected.length > 400 ||
      !isCitableSpan(source.text, selected)
    )
      return null;
    const quote =
      source.kind !== "opening" && source.text.length <= 400
        ? source.text
        : selected;
    const recordedNumbers = new Set(numbersIn(quote));
    if (numbersIn(r.question).some((value) => !recordedNumbers.has(value)))
      return null;
    // Checking both values confirms their presence, not which was replaced.
    // A neutral local question leaves the relationship for the client to verify.
    // In a client question about the duties of an unfilled role, "the hire"
    // can be the subject of a work verb. Keep the separate decision checks.
    let question =
      preview.workflow === "client-intake" && source.kind === "opening"
        ? r.question.replace(
            /(\b(?:will|would|can|could|should|does)\s+)the (?:new )?hire(?=\s+(?:reconcile|maintain|manage|coordinate|handle|review|operate|lead|own|track|prepare|be responsible for)\b)/giu,
            "$1the person in this role",
          )
        : r.question;
    if (source.titleOnly)
      question = translate(
        preview.language,
        "您希望這個職位首先交付甚麼成果？",
      );
    else if (selected !== original) {
      const values = [...new Set(numbersIn(r.question))].join(
        preview.language === "en" ? " and " : "、",
      );
      question = translate(
        preview.language,
        /\b(?:version|migration|upgrade)\b|版本|遷移|升級/iu.test(r.question)
          ? "簡介提到 {values}。就這些版本而言，還有哪些遷移或支援工作需要確認？"
          : "簡介提到 {values}。這些數字涉及哪些尚待確認的工作安排？",
        { values },
      );
    }
    rows.push({
      subject: r.subject,
      source: source.id,
      quote,
      answer:
        source.conversationCue ??
        translate(preview.language, "這個職位首先要解決哪項工作？"),
      question,
    });
  }
  if (preview.workflow === "placement-check-in" && rows.length === 2)
    rows.sort((a, b) => b.source.localeCompare(a.source));
  return { rows };
}
