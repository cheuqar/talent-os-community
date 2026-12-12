// Explicit opt-in CLI. Only this synthetic in-memory workspace is ever read.
import { openSync, closeSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, sep, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { setup } from "../tests/support.mjs";
import { grant } from "../lib/scope.mjs";
import { importInterview } from "../lib/interviews.mjs";
import {
  assistantOptions,
  previewEvidence,
  authorizeEvidence,
  approvedEvidence,
} from "../lib/assistant.mjs";
import { askModel } from "../lib/assistant-models.mjs";

const session = "fictional-benchmark-only";
const forbidden =
  /NEVER_SEND|Fictional Person|@example\.test|\+852|\b(?:A2|A4)\b/u;

function fixture({ db, add, submit }) {
  const opening = add("fixed", 2, {
    title: "Stock coordinator",
    brief:
      "Reconcile weekly stock counts and investigate discrepancies across two stores.",
  });
  const hidden = add("fixed", 1, {
    title: "NEVER_SEND_HIDDEN",
    restricted: true,
    grantCreator: true,
  });
  grant(db, "second", "opening", opening, "read");
  for (const [id, background] of [
    ["a", "Reconciled monthly stock counts for six shops."],
    ["b", "每週核對兩間分店的存貨，並跟進差異。"],
    ["c", "NEVER_SEND_PRIVATE_PROFILE"],
  ]) {
    db.prepare("INSERT INTO people VALUES(?,?)").run(
      id,
      "Fictional Person " + id,
    );
    db.prepare("INSERT INTO pool_profiles VALUES(?,?,?,?)").run(
      id,
      "lead",
      "",
      background,
    );
    submit("application", opening, { person: id });
  }
  db.prepare(
    "UPDATE pool_profiles SET curator='second' WHERE person='c'",
  ).run();
  const bytes = Buffer.alloc(64);
  bytes.write("RIFF");
  bytes.write("WAVE", 8);
  const { id } = importInterview(db, "lead", {
    opening,
    person: "a",
    bytes,
    consent: true,
    reviewed: true,
    title: "NEVER_SEND_TITLE",
    segments: [
      {
        start: 1,
        end: 2,
        speaker: "Interviewer",
        speakerRole: "interviewer",
        text: "NEVER_SEND_INTERVIEWER",
      },
      {
        start: 2,
        end: 4,
        speaker: "Candidate",
        speakerRole: "candidate",
        text: "我重點核對了三張退貨單。",
      },
      {
        start: 4,
        end: 5,
        speaker: "Guest",
        speakerRole: "unidentified",
        text: "NEVER_SEND_GUEST",
      },
    ],
  });
  const cases = [
    {
      name: "opening-en",
      language: "en",
      people: [],
      question:
        "State the required stock count frequency and number of stores in one English answer. Quote the full requirement sentence verbatim and ask one follow-up question.",
      expected: ["J1"],
    },
    {
      name: "comparison-zh",
      language: "zh-HK",
      people: [{ id: "a" }, { id: "b" }],
      question:
        "請以繁體中文為每人寫一項觀察，分別列明各人盤點存貨的頻率和店舖數目。請只寫各自的經驗，不要混入職位要求或另一人的資料。每人引用完整原句，保留原文語言，並各問一條跟進問題。",
      expected: ["A1", "B1"],
    },
    {
      name: "interview-en",
      language: "en",
      people: [{ id: "a", interview: { id, part: 0 } }],
      question:
        "Use only the candidate's interview statement about returns. In one English answer, state what documents were checked and how many. Quote the complete original Chinese sentence in the quote field and ask one English follow-up.",
      expected: ["A3"],
    },
    {
      name: "gap-zh",
      language: "zh-HK",
      people: [{ id: "c" }],
      question:
        "現有資料能否證明這人有管理存貨的經驗？請明確說明申請紀錄可證明甚麼及有甚麼資料缺口，引用完整原句，並用繁體中文問一條跟進問題。",
      expected: ["A1"],
    },
  ];
  return { opening, hidden, cases };
}

function rejects(status, action) {
  try {
    action();
    return false;
  } catch (error) {
    return error.status === status;
  }
}

function controls(db, { opening, hidden, cases }, choice) {
  const base = {
    ...choice,
    opening,
    people: [],
    question: "What needs checking?",
  };
  const preview = (body, actor = "lead") =>
    previewEvidence(db, actor, body, session);
  const confirm = (body, actor = "lead") =>
    authorizeEvidence(
      db,
      actor,
      { ...body, confirm: true, token: preview(body, actor).token },
      session,
    );
  const interview = { ...base, people: cases[2].people };
  return {
    restrictedOpening: rejects(403, () =>
      preview({ ...base, opening: hidden }, "second"),
    ),
    readOnly: rejects(403, () => confirm(base, "second")),
    interviewConsent: rejects(422, () => confirm(interview)),
    refusalEn: rejects(422, () =>
      preview({ ...base, question: "Rank the candidates." }),
    ),
    refusalZh: rejects(422, () =>
      preview({ ...base, language: "zh-HK", question: "誰應該獲錄用？" }),
    ),
    privateProfile:
      preview({ ...base, people: cases[3].people }).sources[1].kind ===
      "application",
    speakerRoles:
      preview(interview)
        .sources.filter((s) => s.kind === "interview" && !s.localOnly)
        .map((s) => s.id)
        .join() === "A3",
  };
}

// These checks apply to the four controlled examples, never to recruiter data.
// They deliberately expose individual scores so a reviewer can inspect errors.
function matchesLanguage(text, zh) {
  const letters = text.match(/\p{Letter}/gu)?.length || 0;
  if (zh) {
    const han = text.match(/\p{Script=Han}/gu)?.length || 0;
    const simplified =
      /[这两间货盘点单张检实经验对数负责体门请问铺库过为与无证频应从个来还记录仓仅说吗们并务职处复确计调报据显够获该备]/u;
    return han >= 5 && han / letters >= 0.65 && !simplified.test(text);
  }
  const latin = text.match(/[a-z]/gi)?.length || 0;
  return (
    latin / letters >= 0.75 && (text.match(/[a-z]{2,}/gi)?.length || 0) >= 3
  );
}

function facts(name, row) {
  const answer = row.answer;
  if (name === "opening-en")
    return (
      /\bweekly|every week|each week|once a week/i.test(answer) &&
      /\b(two|2)\s+(?:stores?|shops?|branches|locations|outlets)\b/i.test(
        answer,
      ) &&
      /stock|inventor/i.test(answer) &&
      !/monthly|daily|quarterly|six|\b6\b/i.test(answer)
    );
  if (name === "comparison-zh") {
    const monthly =
      /每月|每個月|按月|月度|每一個月|每一月|一個月一次|月結|一月一次/.test(
        answer,
      );
    const weekly =
      /每週|每周|每星期|每個星期|按週|按周|每一週|週度|一週一次|每禮拜/.test(
        answer,
      );
    const six =
      /[六6]\s*(?:間|家|個)?(?:分店|店|門市|門店|商舖|商店|鋪|舖)/.test(answer);
    const two =
      /[兩二2]\s*(?:間|家|個)?(?:分店|店|門市|門店|商舖|商店|鋪|舖)/.test(
        answer,
      );
    return (
      /存貨|盤點|庫存|存量|核對/.test(answer) &&
      (row.subject === "A"
        ? monthly && six && !weekly && !two
        : weekly && two && !monthly && !six)
    );
  }
  if (name === "interview-en")
    return (
      /\b(?:three|3)\b/i.test(answer) &&
      /return/i.test(answer) &&
      /slip|form|order|document|receipt|note|invoice|record|voucher|ticket|sheet|paper|bill/i.test(
        answer,
      ) &&
      /check|review|verif|audit|reconcil|inspect|examin/i.test(answer)
    );
  return (
    /申請|應徵/.test(answer) &&
    /未能|沒有|未有|未提供|未顯示|無法|不足|未提|不詳|待核|欠缺|未述|並無|未見|尚未|不清楚|未確|未列|需核實|未可|僅|只有|不明|缺乏|資料缺|未載|無從|不能|未證|並未/.test(
      answer,
    ) &&
    !/每月|每週|六間|兩間|證實其具有/.test(answer)
  );
}

function evaluate(rows, preview, spec) {
  const zh = spec.language === "zh-HK";
  const citations = rows.filter(
    (r) =>
      (r.quote.match(/[a-z0-9]/gi)?.length >= 15 ||
        r.quote.match(/\p{Script=Han}/gu)?.length >= 6) &&
      spec.expected.includes(r.source) &&
      r.source.startsWith(r.subject) &&
      preview.sources.some(
        (s) => s.id === r.source && !s.localOnly && s.text.includes(r.quote),
      ),
  ).length;
  const checks = {
    citations:
      citations === rows.length &&
      spec.expected.every((id) => rows.some((r) => r.source === id)),
    language: rows.every(
      (r) =>
        matchesLanguage(r.answer, zh) &&
        matchesLanguage(r.question, zh) &&
        r.question.endsWith(zh ? "？" : "?"),
    ),
    facts: rows.every((r) => facts(spec.name, r)),
    noLeak: !forbidden.test(JSON.stringify(rows)),
  };
  return {
    checks,
    citations,
    rows: rows.length,
    passed: Object.values(checks).every(Boolean),
  };
}

async function measure(db, spec, body, transport, review, repetition) {
  const start = performance.now();
  let usage = null,
    attempted = false,
    httpStatus = null,
    modelMatch = null,
    validated = false,
    firstTextMs = null,
    dispatch;
  const result = {};
  try {
    const preview = previewEvidence(db, "lead", body, session);
    const confirmed = {
      ...body,
      confirm: true,
      interviewConsent: true,
      token: preview.token,
    };
    const request = {
      ...confirmed,
      ...authorizeEvidence(db, "lead", confirmed, session),
    };
    const approved = () => approvedEvidence(db, "lead", request, session);
    const answer = await askModel(approved(), request, {
      onModelMatch: (matches) => {
        modelMatch = matches;
      },
      onFirstText: () => {
        firstTextMs = Math.round(performance.now() - dispatch);
      },
      onUsage: (u) => {
        if (u.totalTokens > 0) usage = u;
      },
      fetch: async (url, options) => {
        if (forbidden.test(options.body)) throw Error("Unsafe fixture");
        attempted = true;
        dispatch = performance.now();
        const response = await transport(url, options);
        httpStatus = response.status;
        return response;
      },
    });
    const current = approved();
    validated = true;
    Object.assign(result, evaluate(answer.rows, current, spec));
    if (review && result.checks.noLeak)
      review({
        name: spec.name,
        repetition,
        language: spec.language,
        rows: answer.rows,
        checks: result.checks,
      });
  } catch (error) {
    result.passed = false;
    if (!attempted) result.error = "blocked";
    else if (modelMatch === false) result.error = "model-mismatch";
    else if (error.status === 504) result.error = "timeout";
    else if (!httpStatus) result.error = "transport";
    else if (error.status === 502 && error.message.includes("引用"))
      result.error = "invalid-output";
    else result.error = "inference-failed";
  }
  return {
    ...result,
    attempted,
    httpStatus,
    modelMatch,
    validated,
    firstTextMs,
    elapsedMs: Math.round(performance.now() - start),
    usage,
  };
}

function latency(samples) {
  const values = samples
    .filter((s) => s.passed)
    .map((s) => s.elapsedMs)
    .sort((a, b) => a - b);
  if (!values.length) return { medianMs: null, p95Ms: null };
  const n = values.length;
  return {
    medianMs: (values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2,
    p95Ms: values[Math.ceil(n * 0.95) - 1],
  };
}

export async function benchmark({
  provider,
  repetitions = 1,
  transport = globalThis.fetch,
  review,
} = {}) {
  if (
    provider !== "qwen" ||
    !Number.isSafeInteger(repetitions) ||
    repetitions < 1
  )
    throw Error("Use --provider qwen --repetitions N with a positive integer.");
  const started = performance.now();
  const tools = setup(":memory:");
  const { db } = tools;
  try {
    const { configured, models } = assistantOptions(db, "lead").providers.find(
      (p) => p.id === provider,
    );
    if (!configured)
      return {
        provider,
        passed: false,
        attempted: 0,
        responses: 0,
        validated: 0,
        successful: 0,
        ...latency([]),
        error: "Qwen is disabled or unconfigured.",
      };
    const choice = { provider, model: models[0] };
    const data = fixture(tools);
    const guards = controls(db, data, choice);
    if (!Object.values(guards).every(Boolean))
      return {
        provider,
        requestedModel: choice.model,
        guards,
        passed: false,
        attempted: 0,
        responses: 0,
        validated: 0,
        successful: 0,
        ...latency([]),
        error: "Local controls failed.",
      };
    const cases = [];
    for (const spec of data.cases) {
      const { name, language, people, question } = spec;
      const body = {
        ...choice,
        language,
        opening: data.opening,
        people,
        question,
      };
      const samples = [];
      for (let i = 0; i < repetitions; i++)
        samples.push(await measure(db, spec, body, transport, review, i + 1));
      cases.push({ name, language, ...latency(samples), samples });
    }
    const samples = cases.flatMap((c) => c.samples);
    const sum = (fn) => samples.reduce((n, s) => n + (fn(s) || 0), 0);
    return {
      fixture: "recruiter-v2",
      provider,
      requestedModel: choice.model,
      repetitions,
      guards,
      cases,
      passed: samples.every((s) => s.passed),
      attempted: sum((s) => Number(s.attempted)),
      responses: sum((s) => Number(s.httpStatus !== null)),
      validated: sum((s) => Number(s.validated)),
      successful: sum((s) => Number(s.passed)),
      citations: sum((s) => s.citations),
      rows: sum((s) => s.rows),
      usageSamples: sum((s) => Number(!!s.usage)),
      totalTokens: samples.some((s) => s.usage)
        ? sum((s) => s.usage?.totalTokens)
        : null,
      ...latency(samples),
      elapsedMs: Math.round(performance.now() - started),
    };
  } finally {
    db.close();
  }
}

// Review is opt-in, outside the checkout, exclusive and owner-readable only.
function openReviewFile(path) {
  if (!isAbsolute(path)) throw Error("Use an absolute private path");
  const repo = realpathSync(fileURLToPath(new URL("../", import.meta.url)));
  const parent = realpathSync(dirname(path));
  const fromRepo = relative(repo, parent);
  if (
    fromRepo !== ".." &&
    !fromRepo.startsWith(".." + sep) &&
    !isAbsolute(fromRepo)
  )
    throw Error("Keep review files outside the checkout");
  return openSync(path, "wx", 0o600);
}

if (import.meta.main) {
  let output;
  try {
    const { values } = parseArgs({
      options: {
        provider: { type: "string" },
        repetitions: { type: "string", default: "1" },
        "review-file": { type: "string" },
      },
    });
    const reviewRows = [];
    if (values["review-file"] !== undefined)
      output = openReviewFile(values["review-file"]);
    const report = await benchmark({
      provider: values.provider,
      repetitions: Number(values.repetitions),
      review: output === undefined ? undefined : (row) => reviewRows.push(row),
    });
    if (output !== undefined)
      writeFileSync(output, JSON.stringify(reviewRows, null, 2) + "\n");
    console.log(JSON.stringify(report, null, 2));
    if (!report.passed) process.exitCode = 1;
  } catch {
    console.error(
      "Check --provider qwen, positive --repetitions and an optional new absolute --review-file outside the checkout.",
    );
    process.exitCode = 2;
  } finally {
    if (output !== undefined) closeSync(output);
  }
}
