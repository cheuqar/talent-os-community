import { errorText } from "./locale.mjs";

// Only exact, operator-authored translations may supplement a stored record.
const fields = new Set([
  "name",
  "ownerName",
  "coordinator",
  "brief",
  "title",
  "titleOfOpening",
  "headline",
  "background",
  "nextAction",
  "contact",
  "terms",
  "reason",
]);
const editable = new Set([
  "headline",
  "background",
  "brief",
  "nextAction",
  "name",
]);
export function contentLookup(db, locale) {
  if (locale !== "en") return (source) => source;
  const exists = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='localized_content'",
    )
    .get();
  const lookup =
    exists &&
    db.prepare(
      "SELECT translation FROM localized_content WHERE source=? AND locale='en'",
    );
  const cache = new Map();
  return (source) => {
    if (typeof source !== "string" || !/[\u3400-\u9fff]/u.test(source))
      return source;
    if (!cache.has(source))
      cache.set(source, lookup?.get(source)?.translation ?? source);
    return cache.get(source);
  };
}

export function localizeRecords(db, locale, payload) {
  if (locale !== "en") return payload;
  const lookup = contentLookup(db, locale);
  function visit(value) {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    for (const [key, item] of Object.entries(value)) {
      if (key === "error" && typeof item === "string")
        value[key] = errorText(locale, item);
      else if (fields.has(key) && typeof item === "string") {
        const translation = lookup(item);
        if (translation !== item) {
          if (editable.has(key)) (value.originalText ??= {})[key] = item;
          value[key] = translation;
        }
      } else if (key !== "events" && key !== "payload") visit(item);
    }
  }
  visit(payload);
  return payload;
}
