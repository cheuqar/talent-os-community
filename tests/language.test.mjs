import test from "node:test";
import assert from "node:assert/strict";
import { connect } from "../lib/store.mjs";
import { errorText, requestLanguage, translate } from "../lib/locale.mjs";
import { contentLookup, localizeRecords } from "../lib/localized-content.mjs";

test("English is the default and an explicit language choice governs validation", () => {
  const request = (cookie) =>
    new Request("http://localhost/", { headers: { cookie } });
  assert.equal(requestLanguage(request("")), "en");
  assert.equal(requestLanguage(request("talent_language=fr")), "en");
  assert.equal(requestLanguage(request("talent_language=zh-HK")), "zh-HK");
  assert.equal(
    errorText("en", "帳戶或密碼不正確。"),
    "Incorrect account or password.",
  );
  assert.equal(translate("zh-HK", "客戶與職位"), "客戶與職位");
  assert.equal(translate("en", "constructor"), "constructor");
});
test("authored display translations preserve source and never replace transcript evidence", () => {
  const db = connect(":memory:");
  try {
    db.exec(
      "CREATE TABLE localized_content(source TEXT,locale TEXT,translation TEXT,PRIMARY KEY(source,locale))",
    );
    db.prepare("INSERT INTO localized_content VALUES(?,?,?)").run(
      "研究內部流程",
      "en",
      "Research internal workflows",
    );
    const record = {
      brief: "研究內部流程",
      segments: [{ speaker: "甲", text: "研究內部流程" }],
      events: [{ reason: "研究內部流程" }],
    };
    const translated = localizeRecords(db, "en", record);
    assert.equal(translated.brief, "Research internal workflows");
    assert.equal(translated.originalText.brief, "研究內部流程");
    assert.equal(translated.segments[0].text, "研究內部流程");
    assert.equal(translated.events[0].reason, "研究內部流程");
    assert.equal(contentLookup(db, "en")("客戶"), "客戶");
    assert.equal(contentLookup(db, "zh-HK")("研究內部流程"), "研究內部流程");
  } finally {
    db.close();
  }
});
