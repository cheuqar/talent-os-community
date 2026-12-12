import { translate } from "./locale.mjs";
import { demoLocalOnly } from "./assistant-demo.mjs";
import { now, fingerprint, requireThat as check, denied } from "./store.mjs";
import { opening, openingAccess, visible, user } from "./scope.mjs";
import { history, project } from "./timeline.mjs";
import { reviewedInterviews } from "./interviews.mjs";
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

function reviewedParts(db, actor, role, person, id) {
  const rows = reviewedInterviews(db, actor, { opening: role, person, id });
  return rows.flatMap((row) => {
    if (row.opening !== role || row.person !== person || (id && id !== row.id))
      denied();
    // Let the recruiter pick an excerpt even for a long interview. Never send
    // another passage (or a whole unbounded transcript) behind the preview.
    const parts = [];
    for (const segment of row.segments) {
      const text = segment.text.trim();
      for (let i = 0; i < text.length; i += 4000) {
        const excerpt = text.slice(i, i + 4000);
        let part = parts.at(-1);
        if (
          !part ||
          part.length + excerpt.length > 4000 ||
          part.lines.length >= 12
        ) {
          part = {
            id: row.id,
            title: row.title,
            version: row.version,
            part: parts.length,
            start: segment.start,
            end: segment.end,
            length: 0,
            lines: [],
          };
          parts.push(part);
        }
        part.end = Math.max(part.end, segment.end);
        part.length += excerpt.length;
        part.lines.push({
          text: excerpt,
          start: segment.start,
          speaker: segment.speaker,
          // Only a reviewed revision can attest a role. Display names may change.
          speakerRole: segment.speakerRole ?? "unidentified",
        });
      }
    }
    return parts;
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

function redact(text, people, t) {
  let result = text.trim();
  const aliases = new Map();
  for (const p of people) {
    const key = p.name.toLocaleLowerCase();
    aliases.set(
      key,
      aliases.has(key) ? t("候選人") : t("候選人") + " " + p.alias,
    );
  }
  for (const [name, alias] of [...aliases].sort(
    ([a], [b]) => b.length - a.length,
  ))
    result = result.replaceAll(new RegExp(RegExp.escape(name), "giu"), alias);
  return result
    .replace(/https?:\/\/\S+/giu, t("〔網址〕"))
    .replace(/[\w.+-]{1,64}@[\w.-]{1,255}\.[a-z]{2,}/giu, t("〔電郵〕"))
    .replace(/\b[A-Z]{1,2}\d{6}\([0-9A]\)/giu, t("〔證件號碼〕"))
    .replace(/(?:\+?852[\s-]?)?\d{4}[\s-]?\d{4}\b/gu, t("〔電話〕"));
}

const suggested = [
  "請整理職位要求，指出需要向客戶核實的細節，並草擬跟進問題。",
  "請引用具體工作經驗對照職位要求，列出有待核實的資料和面試問題。",
  "請按相同的職位要求並列兩位候選人的經驗和資料缺口，分別草擬跟進問題。",
];

export function previewEvidence(db, actor, request, binding = "") {
  user(db, actor);
  const { language = "en" } = request;
  check(
    language === "en" || language === "zh-HK",
    "請選擇英文或繁體中文。",
    422,
  );
  const t = (key, values) => translate(language, key, values);
  const role = opening(db, actor, identifier(request.opening));
  const state = project(history(db, role.id), now());
  check(state.exists, "此職位尚未生效。", 404);
  const brief = state.briefRevision
    ? JSON.parse(
        db
          .prepare("SELECT body FROM reasons WHERE id=?")
          .get(state.briefRevision).body,
      ).brief
    : role.brief;
  const selected = request.people;
  check(
    Array.isArray(selected) &&
      selected.length <= 2 &&
      new Set(selected.map((p) => p?.id)).size === selected.length,
    "可選擇最多兩位不同的候選人。",
    422,
  );
  const people = selected.map((p, i) => ({
    ...candidate(db, actor, role.id, p?.id),
    alias: i ? "B" : "A",
    interview: p.interview,
  }));
  check(
    typeof request.question === "string" && request.question.length <= 800,
    "請將問題縮短至 800 字以內。",
    422,
  );
  const question =
    redact(request.question, people, t) ||
    t(
      request.focus
        ? "請根據這段引文，指出尚待核實的細節，並草擬下一條問題。"
        : suggested[people.length],
    );
  checkQuestion(question);
  const subjects = people.length
    ? people.map((p) => ({ id: p.alias, name: p.name }))
    : [{ id: "J", name: role.title }];
  const roleLink = { view: "opening", params: { id: role.id } };
  const sources = [];
  function add(id, kind, label, raw, link, speaker) {
    const text = redact(raw, people, t);
    sources.push({
      id,
      kind,
      label,
      text: text.slice(0, 8000),
      shortened: text.length > 8000,
      link,
      speaker,
    });
  }
  add(
    "J1",
    "opening",
    t("職位要求"),
    [role.title, brief].filter(Boolean).join("\n"),
    roleLink,
  );
  for (const p of people) {
    const background = [p.headline, p.background].filter(Boolean).join("\n");
    const personLink = { view: "talents", params: { person: p.id } };
    if (background.trim()) {
      add(p.alias + "1", "profile", t("人才背景"), background, personLink);
    } else {
      check(p.application, "這份履歷暫未有可引用的工作背景。", 422);
      add(
        p.alias + "1",
        "application",
        t("申請紀錄"),
        t("此人曾申請這個職位。單憑申請紀錄無法核實其工作經驗。"),
        personLink,
      );
    }
    if (p.interview != null) {
      const { id, part } = p.interview;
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
      ).find((x) => x.part === part);
      if (!excerpt) denied();
      for (const [i, line] of excerpt.lines.entries()) {
        const generic = /^發言者 (\d+)$/.exec(line.speaker);
        const label = generic
          ? t("發言者 {n}", { n: generic[1] })
          : ["候選人", "面試官", "招聘顧問"].includes(line.speaker)
            ? t(line.speaker)
            : line.speaker;
        add(
          p.alias + (i + 2),
          "interview",
          (excerpt.title || t("面談")) +
            " · " +
            label +
            " · v" +
            excerpt.version,
          line.text,
          {
            view: "interviews",
            params: { id, t: line.start, revision: excerpt.version },
          },
          line.speakerRole,
        );
      }
    }
  }
  const localOnly = demoLocalOnly(db);
  const canSend = !localOnly && openingAccess(db, actor, role, true);
  const scope = {
    language,
    binding,
    actor,
    role: role.id,
    people: selected.map((p) => p.id),
  };
  // Bind each shortcut to an authorized source, including its transcript
  // revision. A page cannot carry a quote into another session or assignment.
  for (const source of sources) {
    source.localOnly = !shareableSource(source);
    source.pin = fingerprint({ scope, source });
  }
  const preview = {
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
        source.text.includes(quote),
      "引文須保留原文的連續字句。",
      422,
    );
    const excerpt = { ...source, text: quote, shortened: false };
    preview.sources = id === "J1" ? [excerpt] : [sources[0], excerpt];
    preview.subjects = subjects.filter((s) => id.startsWith(s.id));
    preview.focus = id;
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
  if (!preview.canSend) denied();
  check(preview.token === body.token, "資料或問題有變，請重新預覽。");
  check(
    !preview.sources.some((s) => s.kind === "interview" && !s.localOnly) ||
      body.interviewConsent === true,
    "請先確認已獲准將逐字稿傳送至所選供應商。",
    422,
  );
  const { provider, model } = body;
  const settings = providerSettings(provider, model);
  const approval = fingerprint({
    binding,
    preview: preview.token,
    endpoint: settings.baseUrl,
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
