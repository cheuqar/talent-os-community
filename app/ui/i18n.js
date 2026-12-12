import { translate, validLanguage } from "../../lib/locale.mjs";
export function language() {
  return validLanguage(
    typeof document === "undefined" ? "en" : document.documentElement.lang,
  );
}
export const t = (source, values) => translate(language(), source, values);

const units = {
  batch: [" 個批次", "batch", "batches"],
  opening: [" 個職位", "opening", "openings"],
  group: [" 個工作組別", "group", "groups"],
  item: [" 項工作", "item", "items"],
  document: [" 份可見文件", "visible document", "visible documents"],
  person: [" 位人才", "person", "people"],
  seat: [" 個席位", "seat", "seats"],
};
export function quantity(n, unit) {
  const [suffix, one, many] = units[unit];
  return language() === "zh-HK" ? n + suffix : n + " " + (n === 1 ? one : many);
}
