import test from "node:test";
import assert from "node:assert/strict";
import { isCitableSpan } from "../lib/assistant-citations.mjs";

test("a literal substring cannot change a count, decimal, date, sign or identifier", () => {
  for (const [source, quote] of [
    ["I processed 218 orders.", "18 orders"],
    ["I counted 12,345 cases.", "345 cases"],
    ["I checked 8.5 batches.", "5 batches"],
    ["We retained ８．５份記錄", "８"],
    ["The net change was −30.", "30"],
    ["Up by 25%.", "25"],
    ["The amount was $19.", "19"],
    ["The 11th of May.", "1th of May"],
    ["2026-03-11", "03-11"],
    ["I used NoSQL tools.", "SQL tools"],
    ["I used Node.js.", "Node"],
    ["I can’t approve it.", "can"],
    ["I reviewed C++.", "C"],
    ["I reviewed C++.", "C+"],
    ["I reviewed C#.", "C"],
    ["Aptitude", "Apt"],
    ["工作共涉及１２３宗", "２３宗"],
    ["處理了二百一十八宗", "十八宗"],
    ["核對了18萬個項目", "18"],
    ["I counted two.", "I counted three."],
    ["A note", ""],
    ["A note", null],
  ])
    assert.equal(isCitableSpan(source, quote), false, quote);
});

test("full occurrences include repeated terms, natural Chinese, technical terms and calendar references", () => {
  for (const [source, quote] of [
    ["218 orders were placed and 18 orders were returned.", "18 orders"],
    ["NoSQL, followed by SQL.", "SQL"],
    ["C++ and C# with .NET and Node.js.", "C++"],
    ["C++ and C# with .NET and Node.js.", "C#"],
    ["C++ and C# with .NET and Node.js.", ".NET"],
    ["C++ and C# with .NET and Node.js.", "Node.js"],
    ["Checked ISO 27001 on 2026-12-01.", "2026-12-01"],
    ["The 11th of May.", "11th of May"],
    ["The 3rd review covered HK$9,101.75.", "HK$9,101.75"],
    ["按時完成三個批次的資料核對", "三個批次"],
    ["負責用Python核對NoSQL數據，覆核了218張訂單。", "Python"],
    ["負責用Python核對NoSQL數據，覆核了218張訂單。", "NoSQL數據"],
    ["負責用Python核對NoSQL數據，覆核了218張訂單。", "218張訂單"],
    ["覆核了８．５份記錄", "８．５份"],
  ])
    assert.equal(isCitableSpan(source, quote), true, quote);
});
