import cv from "./locales/cv.mjs";
import core from "./locales/core.mjs";
import assistant from "./locales/assistant.mjs";
import interviews from "./locales/interviews.mjs";
import operations from "./locales/operations.mjs";

const messages = { ...core, ...assistant, ...interviews, ...cv, ...operations };
export const localeCookie = "talent_language";
export const validLanguage = (value) => (value === "zh-HK" ? "zh-HK" : "en");

export function requestLanguage(request) {
  const cookie = (request.headers.get("cookie") || "")
    .split(";")
    .map((s) => s.trim())
    .find((s) => s.startsWith(localeCookie + "="));
  return validLanguage(cookie?.slice(localeCookie.length + 1));
}

export function translate(locale, source, values = {}) {
  const template =
    locale === "zh-HK"
      ? source
      : Object.hasOwn(messages, source)
        ? messages[source]
        : source;
  return template.replace(/\{(\w+)\}/g, (match, key) =>
    Object.hasOwn(values, key) ? String(values[key]) : match,
  );
}

export function errorText(locale, source) {
  if (locale === "zh-HK" || Object.hasOwn(messages, source))
    return translate(locale, source);
  const required = /^請填寫(.+)（最多 500 字）。$/.exec(source);
  if (required)
    return (
      "Enter a valid " +
      translate(locale, required[1]).toLowerCase() +
      " (up to 500 characters)."
    );
  const segment = /^請確認第 (\d+) 段的發言者。$/.exec(source);
  if (segment)
    return translate(locale, "請確認第 {n} 段的發言者。", { n: segment[1] });
  const text = /^第 (\d+) 段須有內容，最多 16,000 字。$/.exec(source);
  if (text)
    return translate(locale, "第 {n} 段須有內容，最多 16,000 字。", {
      n: text[1],
    });
  return source;
}
