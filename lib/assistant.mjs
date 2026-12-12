import { translate } from "./locale.mjs";
import { demoLocalOnly } from "./assistant-demo.mjs";
import { isCitableSpan } from "./assistant-citations.mjs";
import { now, fingerprint, requireThat as check, denied } from "./store.mjs";
import { sectionSelection, selectedSection } from "./assistant-sections.mjs";
import { singleEvidenceKind } from "./assistant-free.mjs";
import { opening, openingAccess, visible, user } from "./scope.mjs";
import { history, project } from "./timeline.mjs";
import { reviewedInterviews } from "./interviews.mjs";
import {
  deniedActivity,
  needsInterviewContext,
  selectInterviewTurns,
} from "./assistant-interviews.mjs";
import { operationalEvidence } from "./assistant-operations.mjs";
import {
  evidenceKinds,
  interviewPassages,
  interviewQuestions,
  isInterviewWorkflow,
  isOperationalWorkflow,
  workflows,
} from "./assistant-workflows.mjs";
import {
  checkQuestion,
  providerOptions,
  providerSettings,
  shareableSource,
} from "./assistant-models.mjs";

function identifier(id) {
  check(
    typeof id === "string" && id.trim() && id.length < 256,
    "請選擇有效紀錄。",
    422,
  );
  return id;
}

// The applicant name follows the opening grant. Private background text remains curator-only.
function peopleFor(db, actor, role, person = null) {
  return db
    .prepare(
      "SELECT p.id,p.name,ap.id AS application,f.headline,f.background FROM people p " +
        "LEFT JOIN applications ap ON ap.person=p.id AND ap.opening=? " +
        "LEFT JOIN pool_profiles f ON f.person=p.id AND f.curator=? " +
        "WHERE (ap.id IS NOT NULL OR f.person IS NOT NULL) AND (? IS NULL OR p.id=?) ORDER BY p.name,p.id",
    )
    .all(role, actor, person, person);
}

function candidate(db, actor, role, person) {
  const [p] = peopleFor(db, actor, role, identifier(person));
  if (!p) denied();
  return p;
}

function reviewedParts(db, actor, role, person, id, maskLongTurn) {
  const rows = reviewedInterviews(db, actor, { opening: role, person, id });
  return rows.flatMap((row) => {
    if (row.opening !== role || row.person !== person || (id && id !== row.id))
      denied();
    return interviewPassages(row, maskLongTurn);
  });
}

export function assistantOptions(db, actor, query = {}) {
  user(db, actor);
  if (!query.opening) {
    return {
      openings: visible(db, actor).map(({ id, title, ref }) => ({
        id,
        title,
        ref,
      })),
      providers: providerOptions(process.env, demoLocalOnly(db)),
    };
  }
  const role = opening(db, actor, identifier(query.opening));
  if (isOperationalWorkflow(query.workflow)) {
    check(!query.person, "這項工作不需要候選人資料。", 422);
    return {
      canSend: !demoLocalOnly(db) && openingAccess(db, actor, role, true),
      people: [],
    };
  }
  if (query.person) {
    const p = candidate(db, actor, role.id, query.person);
    return {
      interviews: p.application
        ? reviewedParts(db, actor, role.id, p.id).map(
            ({ lines, ...part }) => part,
          )
        : [],
    };
  }
  return {
    canSend: !demoLocalOnly(db) && openingAccess(db, actor, role, true),
    people: peopleFor(db, actor, role.id).map(
      ({ id, name, application, headline, background }) => ({
        id,
        name,
        applied: !!application,
        profile: !!(headline || background),
      }),
    ),
  };
}

const contacts = [
  [/https?:\/\/\S+/giu, "〔網址〕"],
  [/[\w.+-]{1,64}@[\w.-]{1,255}\.[a-z]{2,}/giu, "〔電郵〕"],
  [/\b[A-Z]{1,2}\d{6}\([0-9A]\)/giu, "〔證件號碼〕"],
  [/(?:\+?852[\s-]?)?\d{4}[\s-]?\d{4}\b/gu, "〔電話〕"],
];

function namePattern(name) {
  // "Li" can appear beside Chinese text, but not inside "online".
  const word = /[\p{Script=Latin}\p{M}\p{Nd}_]/u;
  const left = word.test(name[0]) ? "(?<!" + word.source + ")" : "";
  const right = word.test(name.at(-1)) ? "(?!" + word.source + ")" : "";
  return new RegExp(left + RegExp.escape(name) + right, "giu");
}

function redact(text, people, t, preserveOffsets = false) {
  const original = text.trim();
  const aliases = new Map();
  for (const p of people) {
    const key = p.name.toLocaleLowerCase();
    aliases.set(
      key,
      aliases.has(key) ? t("候選人") : t("候選人") + " " + p.alias,
    );
  }
  // Match on the original text. Replacing "Li" first in a URL containing
  // "/li/" could insert a space and leave the rest of the URL visible.
  const ranges = [];
  function collect(pattern, label) {
    for (const match of original.matchAll(pattern))
      ranges.push({
        start: match.index,
        end: match.index + match[0].length,
        label,
      });
  }
  for (const [pattern, key] of contacts) collect(pattern, t(key));
  for (const [name, alias] of aliases) collect(namePattern(name), alias);
  ranges.sort((a, b) => a.start - b.start || b.end - a.end);

  let result = "";
  let cursor = 0;
  for (const { start, end, label } of ranges) {
    // A long interview is masked before it is split. Keep UTF-16 offsets
    // aligned with the local transcript, even across overlapping matches.
    if (start >= cursor) result += original.slice(cursor, start);
    if (preserveOffsets)
      result += "█".repeat(Math.max(0, end - Math.max(start, cursor)));
    else if (start >= cursor) result += label;
    cursor = Math.max(cursor, end);
  }
  return result + original.slice(cursor);
}

const suggested = [
  "請整理職位要求，指出需要向客戶核實的細節，並草擬跟進問題。",
  "請引用具體工作經驗對照職位要求，列出有待核實的資料和面試問題。",
  "請按相同的職位要求並列兩位候選人的經驗和資料缺口，分別草擬跟進問題。",
];

// A restricted source selection excludes the job brief.
function selectedEvidenceQuestion(kind, count) {
  if (kind === "application")
    return count === 2
      ? "這兩項申請紀錄各可確認甚麼？還需要分別向兩位應徵者核實哪些工作例子？"
      : "根據這項申請紀錄，哪些資料已經確認？還需要請應徵者舉甚麼例子，才能了解相關工作經驗？";
  return count === 2
    ? "請根據所選資料，分別列出兩位應徵者的工作經驗和尚待核實的細節，並為每人草擬一條追問。"
    : "所選資料提及哪些工作經驗？哪些細節仍待核實？請草擬一條追問。";
}

export function previewEvidence(db, actor, request, binding = "") {
  user(db, actor);
  const { language = "en", workflow = "free" } = request;
  check(
    typeof workflow === "string" && Object.hasOwn(workflows, workflow),
    "請選擇有效的助理工作。",
    422,
  );
  const guided = isInterviewWorkflow(workflow);
  const debrief = workflow === "interview-debrief";
  const operating = isOperationalWorkflow(workflow);
  const checkIn = workflow === "placement-check-in";
  check(checkIn || request.taskId == null, "請先移除無關的跟進事項。", 422);
  const taskId = checkIn ? request.taskId : undefined;
  check(
    language === "en" || language === "zh-HK",
    "請選擇英文或繁體中文。",
    422,
  );
  const t = (key, values) => translate(language, key, values);
  const role = opening(db, actor, identifier(request.opening));
  const state = project(history(db, role.id), now());
  check(state.exists, "此職位尚未生效。", 404);
  const briefFields = state.briefRevision
    ? JSON.parse(
        db
          .prepare("SELECT body FROM reasons WHERE id=?")
          .get(state.briefRevision).body,
      )
    : {
        brief: role.brief,
        nextAction: role.nextAction,
        deadline: role.deadline,
      };
  const selected = request.people;
  check(
    Array.isArray(selected) &&
      selected.length <= 2 &&
      new Set(selected.map((p) => p?.id)).size === selected.length,
    "可選擇最多兩位不同的候選人。",
    422,
  );
  check(!operating || !selected.length, "這項工作不需要候選人資料。", 422);
  check(!guided || selected.length === 1, "請選擇一位候選人。", 422);
  check(!debrief || selected[0]?.interview, "請選擇已覆核的面試段落。", 422);
  const operation = operating
    ? operationalEvidence({
        role,
        state,
        briefFields,
        workflow,
        taskId,
        language,
      })
    : null;
  const people = selected.map((p, i) => ({
    ...candidate(db, actor, role.id, p?.id),
    alias: i ? "B" : "A",
    interview: p.interview,
  }));
  const rawQuestion =
    workflow !== "free" && request.question === undefined
      ? ""
      : request.question;
  check(
    typeof rawQuestion === "string" && rawQuestion.length <= 800,
    "請將問題縮短至 800 字以內。",
    422,
  );
  const requestedKind = request.evidenceKind ?? "all";
  const question =
    redact(rawQuestion, people, t) ||
    (request.focus
      ? t("請根據這段引文，指出尚待核實的細節，並草擬下一條問題。")
      : workflow === "free" && requestedKind !== "all"
        ? t(selectedEvidenceQuestion(requestedKind, people.length))
        : (operation?.question ??
          t(interviewQuestions[workflow] ?? suggested[people.length])));
  checkQuestion(question);
  check(
    typeof requestedKind === "string" &&
      Object.hasOwn(evidenceKinds, requestedKind) &&
      (requestedKind === "all" || (workflow === "free" && people.length > 0)),
    "請選擇可用的資料來源。",
    422,
  );
  const inferredKind =
    workflow === "free" && people.length && !request.focus
      ? singleEvidenceKind(question)
      : "all";
  let onlyKind = requestedKind === "all" ? inferredKind : requestedKind;
  if (requestedKind !== "all" && inferredKind !== "all") {
    const inferred = new Set(inferredKind.split("+"));
    onlyKind = requestedKind
      .split("+")
      .filter((k) => inferred.has(k))
      .join("+");
    check(onlyKind, "問題指定的來源和選單不同。請先選擇相符的資料來源。", 422);
  }
  const allowedKinds = onlyKind === "all" ? null : new Set(onlyKind.split("+"));
  const subjects = people.map((p) => ({ id: p.alias, name: p.name }));
  if (!people.length || workflow === "interview-prep")
    subjects.unshift({ id: "J", name: role.title });
  const roleLink = { view: "opening", params: { id: role.id } };
  const sections = sectionSelection(request.sections);
  const sources = [];
  function add(id, kind, label, raw, link, speaker) {
    const text = redact(raw, people, t);
    sources.push({
      id,
      kind,
      label,
      ...selectedSection(text, Object.hasOwn(sections, id) ? sections[id] : 0),
      link,
      speaker,
    });
  }
  if (!debrief && !checkIn) {
    add(
      "J1",
      "opening",
      t("職位要求"),
      workflow === "client-intake" && briefFields.brief?.trim()
        ? briefFields.brief
        : [role.title, briefFields.brief].filter(Boolean).join("\n"),
      roleLink,
    );
    if (!briefFields.brief?.trim()) sources[0].titleOnly = true;
    if (operation?.briefCue) sources[0].conversationCue = operation.briefCue;
  }
  for (const {
    id,
    kind,
    label,
    text,
    link,
    conversationCue,
    questionOptions,
  } of operation?.sources ?? []) {
    add(id, kind, label, text, link);
    if (conversationCue) sources.at(-1).conversationCue = conversationCue;
    if (questionOptions) sources.at(-1).questionOptions = questionOptions;
  }
  for (const p of people) {
    const background = [p.headline, p.background].filter(Boolean).join("\n");
    const personLink = { view: "talents", params: { person: p.id } };
    const hasProfile =
      !debrief &&
      (allowedKinds === null || allowedKinds.has("profile")) &&
      !!background.trim();
    if (hasProfile) {
      add(p.alias + "1", "profile", t("人才背景"), background, personLink);
    }
    if (
      !guided &&
      ((allowedKinds === null && !hasProfile) ||
        (allowedKinds?.has("application") && p.application))
    ) {
      check(p.application, "這份履歷暫未有可引用的工作背景。", 422);
      add(
        p.alias + (background.trim() ? "0" : "1"),
        "application",
        t("申請紀錄"),
        t("此人曾申請這個職位。單憑申請紀錄無法核實其工作經驗。"),
        personLink,
      );
    }
    if (p.interview != null) {
      const { id, part, version } = p.interview;
      check(
        p.application && Number.isSafeInteger(part) && part >= 0,
        "請選擇已覆核的面試段落。",
        422,
      );
      const excerpt = reviewedParts(
        db,
        actor,
        role.id,
        p.id,
        identifier(id),
        (text) => redact(text, people, t, true),
      ).find((x) => x.part === part);
      if (!excerpt) denied();
      check(
        (!guided && version === undefined) || version === excerpt.version,
        "逐字稿版本已變更，請重新選擇已覆核的段落。",
      );
      check(
        !guided || excerpt.candidateLines > 0,
        "這一節未有已確認的候選人發言。請選擇另一節或覆核發言者身分。",
        422,
      );
      for (const line of excerpt.lines) {
        if (guided && line.speakerRole !== "candidate") continue;
        const generic = /^發言者 (\d+)$/.exec(line.speaker);
        const label = generic
          ? t("發言者 {n}", { n: generic[1] })
          : ["候選人", "面試官", "招聘顧問"].includes(line.speaker)
            ? t(line.speaker)
            : line.speaker;
        add(
          p.alias + (line.sequence + 2),
          "interview",
          (excerpt.title || t("面談")) +
            " · " +
            label +
            " · v" +
            excerpt.version,
          line.partial ? line.text.replace(/█+/gu, t("〔已隱藏〕")) : line.text,
          {
            view: "interviews",
            params: { id, t: line.start, revision: excerpt.version },
          },
          line.speakerRole,
        );
        if (line.partial) sources.at(-1).partial = true;
      }
    }
  }
  // Section controls describe records that were visible when the recruiter
  // selected them. Narrowing the source set drops an unrelated, authorized
  // section without retaining it in the preview, approval or provider request.
  const allowedSectionIds = new Set(
    sources.filter((s) => s.shortened).map((s) => s.id),
  );
  if (allowedKinds && !allowedKinds.has("profile")) {
    for (const p of people) {
      const background = [p.headline, p.background].filter(Boolean).join("\n");
      const id = p.alias + "1";
      if (Object.hasOwn(sections, id)) {
        const original = redact(background, people, t);
        if (original.length > 8000) {
          selectedSection(original, sections[id]);
          allowedSectionIds.add(id);
        }
      }
    }
  }
  check(
    Object.keys(sections).every((id) => allowedSectionIds.has(id)),
    "請選擇目前資料中可用的段落。",
    422,
  );
  if (allowedKinds) {
    const included = sources.filter(
      (s) =>
        allowedKinds.has(s.kind) &&
        (s.kind !== "interview" || s.speaker === "candidate"),
    );
    check(
      people.every((p) => included.some((s) => s.id.startsWith(p.alias))),
      "所選資料來源未有這位候選人的內容。請選擇另一來源，或加入一節已覆核的面試。",
      422,
    );
    sources.splice(0, sources.length, ...included);
  }
  // An application proves a process event, never a person's experience.
  // With no candidate evidence, use neutral role scenarios only.
  const roleOnly = workflow === "interview-prep" && sources.length === 1;
  if (roleOnly) subjects.pop();
  const interviewTurns = selectInterviewTurns(
    sources,
    workflow,
    request.interviewTurns,
  );
  const localOnly = demoLocalOnly(db);
  const canSend = !localOnly && openingAccess(db, actor, role, true);
  const scope = {
    interviewTurns,
    onlyKind,
    workflow,
    taskId,
    briefRevision: !debrief && !checkIn ? state.briefRevision : undefined,
    language,
    binding,
    actor,
    role: role.id,
    people: selected.map((p) => ({
      id: p.id,
      interview: p.interview?.id,
      part: p.interview?.part,
      version: p.interview?.version,
    })),
  };
  // Bind each shortcut to an authorized source, including its transcript
  // revision. A page cannot carry a quote into another session or assignment.
  for (const source of sources) {
    source.localOnly = !shareableSource(source, workflow);
    source.pin = fingerprint({ scope, source });
  }
  const preview = {
    ...(onlyKind !== "all" && { evidenceKind: onlyKind }),
    workflow,
    roleOnly,
    language,
    question,
    subjects,
    sources,
    canSend,
    demoLocalOnly: localOnly,
  };
  if (request.focus != null) {
    const { id, quote, pin } = request.focus;
    const source = sources.find((s) => s.id === id);
    check(
      source && source.pin === pin,
      "引用資料已變更，請移除引文並重新預覽。",
    );
    check(!source.localOnly, "這段發言只限本機查閱。", 422);
    check(
      typeof quote === "string" &&
        quote.trim() &&
        quote.length <= 400 &&
        isCitableSpan(source.text, quote),
      "請引用原文的連續字句，並保留完整的單字和數字。",
      422,
    );
    const excerpt = { ...source, text: quote, shortened: false, partial: true };
    // The selected words may no longer contain the original denial. Keep
    // that qualification local without sending extra text to the provider.
    if (
      guided &&
      source.kind !== "opening" &&
      deniedActivity(source.text, quote)
    )
      preview.focusedLimit = true;
    const roleBrief = sources.find((s) => s.kind === "opening");
    preview.sources =
      workflow === "free" && roleBrief && id !== roleBrief.id
        ? [roleBrief, excerpt]
        : [excerpt];
    preview.subjects = subjects.filter((s) => id.startsWith(s.id));
    preview.focus = id;
  }
  if (interviewTurns?.length === 0) {
    preview.noCandidateTurns = true;
    preview.canSend = false;
  } else if (
    debrief &&
    needsInterviewContext(preview.sources.filter((s) => !s.localOnly))
  ) {
    preview.localClarification = t(
      "可否用自己的話舉一個具體例子，說明當時的情況？",
    );
    preview.canSend = false;
  }
  const token = fingerprint({ scope, preview });
  return { ...preview, token };
}

// Rebuild the permitted material at approval, before inference and before
// releasing a result. No evidence or approval record is stored on the server.
function confirmation(db, actor, body, binding) {
  check(body.confirm === true, "請先確認傳送範圍。", 422);
  const preview = previewEvidence(db, actor, body, binding);
  check(
    !preview.demoLocalOnly,
    "這個工作區只供本機核對，已停用所有 AI 供應商。",
    403,
  );
  check(
    !preview.noCandidateTurns,
    "未有選取候選人發言，所有資料只供本機查閱。",
    422,
  );
  check(
    !preview.localClarification,
    "引文只供本機澄清。請另選有工作細節的段落。",
    422,
  );
  if (!preview.canSend) denied();
  check(preview.token === body.token, "資料或問題有變，請重新預覽。");
  check(
    !preview.sources.some((s) => s.kind === "interview" && !s.localOnly) ||
      body.interviewConsent === true,
    "請先確認已獲准將逐字稿傳送至所選供應商。",
    422,
  );
  const { provider, model } = body;
  const settings = providerSettings(body);
  const approval = fingerprint({
    binding,
    preview: preview.token,
    endpoint: settings.baseUrl ?? settings.endpoint,
    region: settings.region,
    provider,
    model,
  });
  return { approval, preview };
}

// This call stays local. Only the signed-in session can obtain an approval
// for an allowed provider/model matching its current preview and permissions.
export function authorizeEvidence(db, actor, body, binding) {
  const { approval } = confirmation(db, actor, body, binding);
  return { approval };
}

export function approvedEvidence(db, actor, body, binding) {
  const { preview, approval } = confirmation(db, actor, body, binding);
  check(body.approval === approval, "請重新確認供應商、模型和傳送內容。");
  return preview;
}
