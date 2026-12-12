import {
  completeBoundary,
  completeExcerpt,
  cutsToken,
} from "./assistant-citations.mjs";

// Source keys double as Traditional Chinese labels. Keep this module free of
// server dependencies because the task picker shares it with the API.
export const evidenceKinds = {
  all: "目前選取的資料",
  profile: "只用人才背景",
  interview: "只用已覆核的候選人發言",
  application: "只用申請紀錄",
  "profile+interview": "人才背景及已覆核發言",
  "profile+application": "人才背景及申請紀錄",
  "interview+application": "已覆核發言及申請紀錄",
  "profile+interview+application": "候選人資料及申請紀錄",
};

export const workflows = {
  free: "自由提問",
  "client-intake": "與客戶確認職位要求",
  "interview-prep": "準備面試",
  "interview-debrief": "面試回顧與跟進",
  "placement-check-in": "到職跟進",
};

export const isInterviewWorkflow = (workflow) =>
  workflow === "interview-prep" || workflow === "interview-debrief";

export const isOperationalWorkflow = (workflow) =>
  workflow === "client-intake" || workflow === "placement-check-in";

export const interviewQuestions = {
  "interview-prep":
    "請根據職位要求擬定面試問題，再按候選人的現有資料追問具體例子。每條問題只引用一項資料，並列出聆聽重點。",
  "interview-debrief":
    "請按時間整理候選人已覆核的發言，找出值得跟進的具體細節，並為每段引文草擬一條可直接向候選人提出的問題。",
};

const passageLength = 4000;

function passageEnd(text, start) {
  const limit = start + passageLength;
  if (limit >= text.length) return text.length;
  // Prefer a nearby pause. Never split a number just to fill the passage.
  let nearest = 0;
  for (let at = limit; at > limit - 600; at--) {
    if (cutsToken(text, at)) continue;
    if (!nearest) nearest = at;
    if (/[\s。！？!?,，;；]/u.test(text[at - 1])) return at;
  }
  if (nearest) return nearest;
  // A single exceptionally long token may have no natural break.
  return completeBoundary(text, start, limit);
}

// Use identical boundaries in the transcript link, menu and authorised
// preview. A server-only mask can hide sensitive text before a long turn is
// split, preserving its original character offsets.
export function interviewPassages(row, maskLongTurn) {
  // Let the recruiter pick an excerpt even for a long interview. Never send
  // another passage (or a whole unbounded transcript) behind the preview.
  const parts = [];
  let sequence = 0;
  for (const segment of row.segments) {
    const text = segment.text.trim();
    const partial = text.length > passageLength;
    const safe = partial && maskLongTurn ? maskLongTurn(text) : text;
    for (let i = 0; i < text.length; ) {
      const end = passageEnd(text, i);
      const excerpt = completeExcerpt(text, i, end, safe);
      const rawLength = end - i;
      i = end;
      let part = parts.at(-1);
      if (
        !part ||
        part.length + rawLength > passageLength ||
        part.lines.length >= 12
      ) {
        part = {
          id: row.id,
          title: row.title,
          version: row.version,
          part: parts.length,
          start: segment.start,
          end: segment.end,
          length: 0,
          candidateLines: 0,
          lines: [],
        };
        parts.push(part);
      }
      part.end = Math.max(part.end, segment.end);
      part.length += rawLength;
      if (segment.speakerRole === "candidate") part.candidateLines++;
      part.lines.push({
        sequence: sequence++,
        text: excerpt,
        ...(partial && { partial: true }),
        start: segment.start,
        speaker: segment.speaker,
        // Only a reviewed revision can attest a role. Display names may change.
        speakerRole: segment.speakerRole ?? "unidentified",
      });
    }
  }
  return parts;
}
