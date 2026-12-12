"use client";
import { localeCookie } from "../../lib/locale.mjs";
import { language, t } from "./i18n.js";

export default function LanguagePicker() {
  return (
    <label className="language-picker">
      <span>{t("語言")}</span>
      <select
        aria-label="Language / 語言"
        value={language()}
        onChange={(e) => {
          document.cookie =
            localeCookie +
            "=" +
            e.target.value +
            "; Path=/; Max-Age=31536000; SameSite=Lax";
          location.reload();
        }}
      >
        <option value="en" lang="en">
          English
        </option>
        <option value="zh-HK" lang="zh-HK">
          繁體中文
        </option>
      </select>
    </label>
  );
}
