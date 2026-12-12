import { requireThat as check } from "./store.mjs";

import { completeBoundary, completeExcerpt } from "./assistant-citations.mjs";

const maximum = 8000;
const invalid = "請選擇目前資料中可用的段落。";

export function sectionSelection(value = {}) {
  check(
    value && typeof value === "object" && !Array.isArray(value),
    invalid,
    422,
  );
  for (const [id, section] of Object.entries(value)) {
    check(
      /^[JAB][1-9]\d*$/.test(id) &&
        Number.isSafeInteger(section) &&
        section >= 0,
      invalid,
      422,
    );
  }
  return value;
}

// Partitions are continuous ranges of the redacted record. Prefer a nearby line
// or word break and retain every character, including text on either side of it.
export function selectedSection(text, section = 0) {
  if (text.length <= maximum) {
    check(section === 0, invalid, 422);
    return { text, shortened: false };
  }
  let start = 0;
  const ends = [];
  while (start + maximum < text.length) {
    let end = start + maximum;
    const nearEnd = start + Math.floor(maximum * 0.85);
    const tail = text.slice(nearEnd, end);
    const line = tail.lastIndexOf("\n");
    if (line >= 0) end = nearEnd + line + 1;
    else {
      const space = tail.lastIndexOf(" ");
      if (space >= 0) end = nearEnd + space + 1;
      else end = completeBoundary(text, start, end);
    }
    ends.push(end);
    start = end;
  }
  ends.push(text.length);
  check(section < ends.length, invalid, 422);
  return {
    text: completeExcerpt(
      text,
      section === 0 ? 0 : ends[section - 1],
      ends[section],
    ),
    shortened: true,
    partial: true,
    section,
    sectionCount: ends.length,
  };
}
