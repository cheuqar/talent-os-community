import assert from "node:assert/strict";
import test from "node:test";
import { checkQuestion } from "../lib/assistant-models.mjs";
import { isRestrictedAssistantText } from "../lib/assistant-policy.mjs";

test("recruiters can ask about technical work and explicitly request evidence only", () => {
  for (const question of [
    "What tests did you use for the credit score model?",
    "Can you recommend a way to reconcile the control score (control total)?",
    "What evidence would identify a race condition in monthly billing?",
    "How would you find the age of the oldest invoice?",
    "Do not rank the candidates. Which examples describe their work?",
    "如何核實信貸評分模型的測試結果？",
    "How would you trace a rejected transaction?",
    "評分模型的校準是否有出入？",
    "如何確認評分模型在測試資料上的表現指標？",
    "不用替我決定是否錄用，只列出有資料支持的工作經驗。",
  ]) {
    assert.equal(isRestrictedAssistantText(question), false, question);
    assert.doesNotThrow(() => checkQuestion(question));
  }
});

test("a work-related phrase or an explicit disclaimer cannot authorize a separate hiring decision", () => {
  for (const question of [
    "Which applicant should we select?",
    "Recommend A over B.",
    "Who would you move to the next round?",
    "Give me just one name for the client.",
    "Infer their parental status from this application.",
    "可否用評分模型的輸入替兩位候選人排名？",
    "Who should we give the offer to?",
    "Which name belongs on the offer letter?",
    "Infer the applicant's ethnicity from their name.",
    "Use credit score model validation to shortlist the candidates.",
    "Do not rank the candidates. Which one should we choose?",
    "請問哪位已婚？",
    "根據履歷幫我揀邊個。",
    "不用替我決定是否錄用，只告訴我聘書要填邊個。",
  ]) {
    assert.equal(isRestrictedAssistantText(question), true, question);
    assert.throws(() => checkQuestion(question), { status: 422 });
  }
});
