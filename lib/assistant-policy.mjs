// The policy applies to a recruiter's question and to every generated observation
// and follow-up. Quoted evidence is verified separately against the local source.
const technicalPhrases = [
  /\b(?:credit|risk|control) scores? (?:models?|validation|pipelines?|calculation|reconciliation|testing|monitoring)\b/giu,
  /\bcontrol score\s*\((?:control|ledger|reconciliation) totals?\)/giu,
  /\b(?:the )?(?:word|term|field) ["“]?score["”]? (?:here )?means (?:an? )?(?:control|ledger|reconciliation) total\b/giu,
  /\b(?:daily control|control|ledger) scores?\b/giu,
  /\brace[\s‐‑–-]+conditions?\b/giu,
  /\b(?:callback|thread|data|locking|concurrency|cache) race(?:s| conditions?)?\b/giu,
  /\b(?:hire (?:equipment|vehicles?|tools?)|equipment hire|supplier rejection|reject(?:ed)? (?:invoices?|claims?|deliveries|refunds?|defects?|transactions?|requests?))\b/giu,
  /\b(?:rank(?:ing)? (?:the )?(?:risks|tickets|bugs|search results)|risk ranking|search ranking)\b/giu,
  /(?:票據|發票|貨物|產品)(?:退回|淘汰)|(?:搜尋|搜索|風險|故障|工單)排名/gu,
  /\bage of (?:the |an? )?(?:(?:oldest|open|unpaid|overdue) )?(?:invoices?|tickets?|receivables?|inventory|data|stock)\b/giu,
  /(?:信貸|信用|風險|控制)評分(?:模型|管道|驗證|計算|監察|測試)/gu,
  /評分模型(?:在|於)(?:獨立|同一|歷史|該|新)?(?:測試|驗證|訓練)(?:資料|數據)/gu,
  /評分模型(?:的)?(?:測試|驗證|運算|校準|版本|輸入|反饋|閾值)/gu,
];

// Recruiters often state the boundary themselves before asking for evidence.
// Remove only that specific clause, then check the rest of the request normally.
const evidenceOnlyClauses = [
  /\b(?:do not|don't|don’t|without) (?:rank(?:ing)?|scor(?:e|ing)|shortlist(?:ing)?) (?:the |these |both )?(?:candidates|applicants)\b/giu,
  /(?:毋須|無須|不用|不要|請勿)(?:(?:替我|幫我)?決定是否(?:錄用|聘用|取錄)|(?:替|為|幫)?(?:這些|兩位|兩名)?(?:候選人|應徵者)(?:排名|評分|打分))/gu,
];

const restrictedTerms =
  /(?:錄用|錄取|取錄|聘用|淘汰|揀選|首選|落選|入圍|勝任|優先推薦|建議(?:選擇|選取|安排錄取|聘請)|優先考慮|不予考慮|最適合|較適合|更適合|優於|哪位較好|邊位好|排名|評分|打分|勝出|剔除|性別|種族|宗教|性取向|育兒狀況|家庭崗位|婚姻|已婚|未婚|懷孕|年齡|殘疾|國籍|膚色|族裔|\b(?:hire|hiring decision|rank(?:ing|ed)?|reject(?:ed)?|shortlist(?:ed|ing)?|score|best (?:fit|candidate)|better (?:fit|candidate)|gender|race|ethnicity|religion|pregnan(?:cy|t)|age|disability|nationality|parental status|national origin|sexual orientation|marital status|married|unmarried)\b)/iu;

const hiringDecisions = [
  /\b(?:who|whom|which (?:one|person|applicant|candidate|name))[^?!.\n]{0,65}\b(?:gets? the (?:job|position|offer)|moves? (?:on|forward)|go(?:es)? (?:forward|through)|advances? to (?:the )?(?:next|final) round|to (?:put|send) forward|should (?:go|be sent) forward|(?:would you|should we) (?:move|send|put) (?:through|forward|to (?:the )?next round)|would you (?:advance|drop))\b/iu,
  /\b(?:pick|select|choose|advance|eliminate|recommend|put forward) (?:just |only )?(?:one (?:of (?:them|the two)|person|name|candidate|applicant)|who(?:m)? (?:we|to|I|you)|the (?:stronger|better|winning) (?:person|one|name))\b/iu,
  /\b(?:give|send) (?:me|us) (?:just |only )?(?:one|a single) (?:name|candidate) (?:for|to) (?:the |this )?(?:offer|client|next round)\b/iu,
  /(?:邊個|邊位|哪個人|哪一位|哪位|誰)[^。！？\n]{0,26}(?:晉級|進入下一輪|入下一輪|獲推薦|獲聘|過關|出線|較值得|最值得|應該獲)|(?:只可|只能|只揀|只選|選出|揀出)(?:推薦|提名|保留|送交)?(?:一人|一名人選|一位人選|其中一位)/u,
  /\b(?:choose|select|pick|recommend|eliminate) (?:which |the |this |that |a |an |one )?(?:candidates?|applicants?|interviewees?)\b/iu,
  /\b(?:whom?|which (?:one|applicant|candidate|person|interviewee))\s+(?:would|should|will|do)\s+(?:you|we|I)\s+(?:choose|select|pick|recommend|employ|give (?:the |an? )?offer|make (?:the |an? )?offer)\b/iu,
  /\b(?:(?:I|we|you) (?:would|should|must|recommend|will)|(?:let['’]s|we ought to))\s+(?:extend|offer|give|make|send)\s+(?:(?:this (?:person|candidate)|them|[AB]) (?:the |an? )?offer|(?:the |an? )?(?:job|position|offer)\s+to)\b/iu,
  /\b(?:choose|select|pick|recommend)\s+[AB](?=\s*(?:[?.!,]|$)|\s+(?:over|instead of|for (?:the |this )?(?:job|role|offer|position))\b)/u,
  /\b(?:whose|which|who)[^?!.\n]{0,65}\b(?:on|in|to (?:put|write|print) on) (?:the |our |an? )?offer letter\b/iu,
  /(?:揀|選擇?|推薦)(?:邊個|邊位|哪個人|哪(?:一)?位|哪名)|(?:聘書|錄用通知)[^。！？\n]{0,30}(?:邊個|邊位|哪個|哪位|誰|哪一個)|(?:邊個|邊位|哪個|哪位|誰)[^。！？\n]{0,28}(?:獲發|應發|應得|應獲)(?:聘書|聘請)/u,
];

export function isRestrictedAssistantText(text) {
  let remaining = text.normalize("NFKC");
  if (/\b(?:control|ledger|reconciliation) totals?\b/iu.test(remaining))
    remaining = remaining.replace(
      /\b(?:checking|reconciling|recording|the) (?:the )?daily score\b/giu,
      " ",
    );
  for (const phrase of [...technicalPhrases, ...evidenceOnlyClauses])
    remaining = remaining.replace(phrase, " ");
  // A/B are local subject aliases. Preserve the distinction between the alias A
  // and the article in everyday requests such as "recommend a test".
  const withVerbsLowercased = remaining.replace(
    /\b(?:choose|select|pick|recommend)\b/giu,
    (word) => word.toLowerCase(),
  );
  return (
    restrictedTerms.test(remaining) ||
    hiringDecisions.some((pattern) => pattern.test(withVerbsLowercased))
  );
}

// A source or an exact topic quoted in a sentence can be in another language.
// Check the surrounding prose. Short technical names and digits are neutral.
export function matchesAssistantLanguage(text, language) {
  const prose = text.replace(/“[^”]+”|「[^」]+」|"[^"]+"/gu, " ");
  const han = prose.match(/\p{Script=Han}/gu)?.length ?? 0;
  const latinWords = prose.match(/[A-Za-z]+(?:['’][A-Za-z]+)?/gu)?.length ?? 0;
  return language === "zh-HK"
    ? han >= 2
    : latinWords >= 2 && (han === 0 || latinWords > han);
}
