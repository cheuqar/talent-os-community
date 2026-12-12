"use client";
import { useEffect, useRef, useState } from "react";
import {
  activeOrganization,
  ErrorOrLoading,
  Field,
  Link,
  Note,
  url,
} from "./common";
import { t, language } from "./i18n.js";
import {
  evidenceKinds,
  isInterviewWorkflow,
  isOperationalWorkflow,
  workflows,
} from "../../lib/assistant-workflows.mjs";
import "../assistant.css";

async function request(params, body, signal) {
  const org = activeOrganization();
  const headers = org ? { "x-talent-organization": org } : {};
  if (body) headers["Content-Type"] = "application/json";
  const response = await fetch(
    "/api/assistant" + (params ? "?" + params : ""),
    {
      method: body ? "POST" : "GET",
      headers,
      cache: "no-store",
      body: body ? JSON.stringify(body) : undefined,
      signal,
    },
  );
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || t("未能讀取資料。"));
    error.status = response.status;
    throw error;
  }
  return data;
}

function useLookup(params) {
  const key = params && new URLSearchParams(params).toString();
  const [result, set] = useState({});
  useEffect(() => {
    if (key == null) return;
    const controller = new AbortController();
    request(key, null, controller.signal)
      .then((data) => set({ key, data }))
      .catch((e) => {
        if (!controller.signal.aborted) set({ key, error: e.message });
      });
    return () => controller.abort();
  }, [key]);
  return key != null && result.key === key ? result : {};
}

function clock(seconds) {
  const millis = Math.round(seconds * 1000);
  const fraction = String(millis % 1000)
    .padStart(3, "0")
    .replace(/0+$/, "");
  return (
    Math.floor(millis / 60000) +
    ":" +
    String(Math.floor(millis / 1000) % 60).padStart(2, "0") +
    (fraction ? "." + fraction : "")
  );
}

function usePassages(opening, people, value, guided) {
  const person = people?.find((p) => p.id === value.id);
  const records = useLookup(
    person?.applied ? { opening, person: person.id } : null,
  );
  const interviews = records.data?.interviews;
  const selected = interviews?.find(
    (p) =>
      p.id === value.interview?.id &&
      p.version === value.interview.version &&
      p.part === value.interview.part &&
      (!guided || p.candidateLines),
  );
  return { person, records, interviews, selected };
}

function Person({
  alias,
  opening,
  people,
  exclude,
  value,
  onChange,
  workflow,
  passages,
}) {
  const guided = isInterviewWorkflow(workflow);
  const debrief = workflow === "interview-debrief";
  const names = new Set();
  const duplicates = new Set();
  for (const p of people) {
    const key = p.name.toLocaleLowerCase();
    if (names.has(key)) duplicates.add(key);
    names.add(key);
  }
  const { person, records, interviews, selected } = passages;
  return (
    <div className="assist-person">
      <Field label={t("候選人 {alias}", { alias })}>
        <select
          required={guided}
          value={value.id}
          onChange={(e) => onChange({ id: e.target.value })}
        >
          <option value="">
            {t(
              guided
                ? "選擇候選人"
                : alias === "A"
                  ? "只看職位要求"
                  : "加入第二位作比較",
            )}
          </option>
          {people
            .filter((p) => p.id !== exclude && (!debrief || p.applied))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {duplicates.has(p.name.toLocaleLowerCase())
                  ? " · " + p.id.slice(-8)
                  : ""}{" "}
                · {t(p.applied ? "已申請" : "人才名冊")}
                {p.profile ? " · " + t("有背景資料") : ""}
              </option>
            ))}
        </select>
      </Field>
      {person?.applied &&
        (!interviews ? (
          <ErrorOrLoading result={records} />
        ) : !interviews.length ? (
          <small>{t("未有已覆核逐字稿")}</small>
        ) : (
          <Field label={t("{alias} 的已覆核逐字稿", { alias })}>
            <select
              required={debrief}
              value={selected ? JSON.stringify(value.interview) : ""}
              onChange={(e) =>
                onChange({
                  id: person.id,
                  interview: e.target.value ? JSON.parse(e.target.value) : null,
                })
              }
            >
              <option value="">
                {t(debrief ? "選擇一節逐字稿" : "不包括逐字稿")}
              </option>
              {interviews.map(
                ({ id, part, version, title, start, end, candidateLines }) => (
                  <option
                    key={id + "-" + part}
                    value={JSON.stringify({ id, part, version })}
                    disabled={guided && !candidateLines}
                  >
                    {title || t("面談")} · v{version} ·{" "}
                    {t("第 {part} 節", { part: part + 1 })}
                    {" · "}
                    {clock(start)}–{clock(end)}
                    {guided &&
                      " · " + t("候選人摘錄 {n} 段", { n: candidateLines })}
                  </option>
                ),
              )}
            </select>
          </Field>
        ))}
      {selected && guided && (
        <small>
          {clock(selected.start)}–{clock(selected.end)} ·{" "}
          {t("候選人摘錄 {n} 段", { n: selected.candidateLines })}
        </small>
      )}
      {interviews && value.interview && !selected && (
        <>
          <Note error>{t("逐字稿版本已變更，請重新選擇已覆核的段落。")}</Note>
          <button
            type="button"
            className="plain"
            onClick={() => onChange({ id: person.id })}
          >
            {t("清除舊段落")}
          </button>
        </>
      )}
      {guided && person?.applied && (
        <>
          {interviews?.length > 0 &&
            !interviews.some((i) => i.candidateLines) && (
              <small>{t("請先在逐字稿確認候選人的發言者身分。")}</small>
            )}
          <Link view="interviews" params={{ opening, person: person.id }}>
            {t("查看面試及覆核逐字稿")}
          </Link>
        </>
      )}
    </div>
  );
}

function Source({ source, onSection, onTurn, busy }) {
  const { id, label, text, link, shortened, kind } = source;
  return (
    <div id={"assist-" + id} className="assist-source" tabIndex={-1}>
      <div>
        <span className="assist-cite">{id}</span>
        <Link {...link} target="_blank" rel="noreferrer">
          {kind === "interview" && clock(link.params.t) + " · "}
          {label} ↗
        </Link>
      </div>
      {kind === "interview" && source.partial && (
        <small>{t("發言節錄，時間連結指向這段發言的開頭。")}</small>
      )}
      {source.omitted ? (
        <small className="assist-local-only">
          {t("只限本機查閱 · 已從本次要求移除")}
        </small>
      ) : (
        source.localOnly && (
          <small className="assist-local-only">
            {t("只限本機查閱 · 未確認為候選人發言")}
          </small>
        )
      )}
      {shortened && (
        <div className="assist-sections">
          <small>
            {t("只分享已選段落 · 第 {part} 段，共 {total} 段", {
              part: source.section + 1,
              total: source.sectionCount,
            })}
          </small>
          <div>
            <button
              type="button"
              className="light"
              disabled={busy || source.section === 0}
              onClick={() => onSection(id, source.section - 1)}
            >
              {t("上一段資料")}
            </button>
            <button
              type="button"
              className="light"
              disabled={busy || source.section === source.sectionCount - 1}
              onClick={() => onSection(id, source.section + 1)}
            >
              {t("下一段資料")}
            </button>
          </div>
        </div>
      )}
      {shortened ? (
        <div
          className="assist-excerpt"
          tabIndex={0}
          role="region"
          aria-label={label}
        >
          <p>{text}</p>
        </div>
      ) : (
        <p>{text}</p>
      )}
      {kind === "interview" && onTurn && (
        <label className="assist-include">
          <input
            id={"assist-include-" + id}
            type="checkbox"
            checked={!source.omitted}
            disabled={busy}
            onChange={(event) => onTurn(id, event.target.checked)}
          />
          {t("本次包括 {id}", { id })}
        </label>
      )}
      {source.conversationCue && (
        <p className="assist-cue">
          <strong>{t("本機通話提示")}</strong> · {source.conversationCue}
        </p>
      )}
    </div>
  );
}

function Evidence({ preview, answered, onSection, onTurn, busy }) {
  const { sources, subjects, question, focus } = preview;
  const candidateTurns = sources.filter((s) => s.kind === "interview");
  const choosing =
    isInterviewWorkflow(preview.workflow) &&
    !focus &&
    !answered &&
    candidateTurns.length > 0;
  return (
    <>
      <h2 tabIndex={-1} id={answered ? undefined : "assist-output"}>
        {t(answered ? "本機引用資料" : "本機資料預覽")}
      </h2>
      {!answered && (
        <>
          {preview.evidenceKind && (
            <small>{t(evidenceKinds[preview.evidenceKind])}</small>
          )}
          {focus && <strong>{t("追問 {id}", { id: focus })}</strong>}
          <p className="assist-question">{question}</p>
        </>
      )}
      {preview.roleOnly && (
        <Note>
          {t(
            "這位候選人暫時沒有可引用的工作背景或所選發言，本次只根據職位要求擬題。",
          )}
        </Note>
      )}
      {choosing && (
        <p role="status" className="assist-selection">
          {preview.noCandidateTurns
            ? t("未有選取候選人發言，所有資料只供本機查閱。")
            : t(
                "已選 {count} 段候選人發言，共 {total} 段。取消勾選即可將該段保留在本機。",
                {
                  count: candidateTurns.filter((s) => !s.omitted).length,
                  total: candidateTurns.length,
                },
              )}
        </p>
      )}
      {preview.localClarification && (
        <div className="assist-question">
          <strong>{t("本機澄清問題")}</strong>
          <p>{preview.localClarification}</p>
          <small>
            {t(
              "這一節只有簡短回應，暫時沒有可核對的工作細節。請選擇另一節，或直接向候選人查詢。",
            )}
          </small>
        </div>
      )}
      {sources
        .filter((s) => s.id.startsWith("J"))
        .map((source) => (
          <Source
            key={source.id}
            source={source}
            onSection={onSection}
            busy={busy}
          />
        ))}
      <div className="assist-pair">
        {subjects
          .filter((s) => s.id !== "J")
          .map((s) => (
            <section key={s.id}>
              <h3>
                {s.id} · {s.name}
              </h3>
              {sources
                .filter((item) => item.id.startsWith(s.id))
                .map((item) => (
                  <Source
                    source={item}
                    key={item.id}
                    onSection={onSection}
                    onTurn={choosing ? onTurn : undefined}
                    busy={busy}
                  />
                ))}
            </section>
          ))}
      </div>
    </>
  );
}

function providerLabel(provider) {
  if (provider.id === "bedrock") return provider.label + " · " + provider.region;
  return provider.id === "qwen" ? t("Qwen（自設伺服器）") : provider.label;
}

// Keep only the evidence actually quoted in a completed turn. Links belong to
// that turn, so an earlier A2 cannot point to a later preview's A2.
function completedTurn(preview, result, selected, payload) {
  const { opening, people, workflow, taskId, language, focus, sections } =
    payload;
  return {
    workflow,
    token: preview.token,
    // Recheck the original evidence before any explicit clipboard action.
    // Never retain a provider approval, credentials or a raw typed question.
    verify:
      workflow !== "free"
        ? {
            action: "preview",
            opening,
            people,
            workflow,
            taskId,
            language,
            focus,
            sections,
            interviewTurns: payload.interviewTurns,
            question: preview.question,
          }
        : null,
    provider: providerLabel(selected),
    model: result.model,
    question: preview.question,
    subjects: preview.subjects,
    rows: result.rows.map((row) => {
      const { link, pin, kind, section, sectionCount, partial } =
        preview.sources.find((s) => s.id === row.source);
      const contextSource =
        row.questionContext &&
        preview.sources.find(
          (source) =>
            source.id === row.questionContext.source &&
            source.kind === "opening" &&
            !source.localOnly &&
            source.text.includes(row.questionContext.quote),
        );
      return {
        ...row,
        questionContext: contextSource && {
          source: contextSource.id,
          kind: contextSource.kind,
          link: contextSource.link,
          section: contextSource.section,
          sectionCount: contextSource.sectionCount,
        },
        link,
        pin,
        kind,
        section,
        sectionCount,
        partial,
        evidenceKind: preview.evidenceKind ?? "all",
      };
    }),
  };
}

function citation({ source, kind, link, section, sectionCount }) {
  if (kind !== "interview")
    return sectionCount
      ? source + " · " + t("第 {number} 段", { number: section + 1 })
      : source;
  const { t: start, revision } = link.params;
  return source + " · v" + revision + " · " + clock(start);
}

function notes(turn) {
  const interview = isInterviewWorkflow(turn.workflow);
  return [
    t(workflows[turn.workflow]),
    ...turn.rows.map((row) =>
      [
        "[" + citation(row) + "] " + row.quote,
        (interview ? t("面試問題") : t("建議追問")) + " · " + row.question,
        (interview ? t("聆聽重點") : t("通話提示")) + " · " + row.answer,
        new URL(url(row.link.view, row.link.params), location.href).href,
      ].join("\n"),
    ),
  ].join("\n\n");
}

function CopyNotes({ turn, busy, onExpired }) {
  const [state, setState] = useState("");
  const current = useRef(null);
  useEffect(() => () => current.current?.abort(), []);
  async function copy() {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setState("checking");
    try {
      const preview = await request("", turn.verify, controller.signal);
      if (controller.signal.aborted) return;
      if (preview.token !== turn.token || !preview.canSend) {
        onExpired();
        return;
      }
      await navigator.clipboard.writeText(notes(turn));
      setState("copied");
    } catch (e) {
      if (controller.signal.aborted) return;
      if ([401, 403, 404, 409, 422].includes(e.status)) onExpired();
      else setState("failed");
    } finally {
      current.current = null;
    }
  }
  return (
    <div className="assist-copy">
      <button
        type="button"
        className="light"
        onClick={copy}
        disabled={busy || state === "checking"}
      >
        {t(state === "checking" ? "正在核對…" : "複製筆記")}
      </button>
      <small role="status">
        {t(
          state === "copied"
            ? "已複製筆記和原文連結，請妥善保管。"
            : state === "failed"
              ? "未能複製筆記，請檢查網絡和瀏覽器的剪貼簿權限。"
              : "筆記包含引文及工作區連結，只供獲授權人士查閱。",
        )}
      </small>
    </div>
  );
}

function Conversation({ turns, onFollow, onClear, onExpired, busy, answered }) {
  return (
    <section className="assist-conversation" aria-label={t("本次對話")}>
      <div className="assist-heading">
        <h2 tabIndex={-1} id={answered ? "assist-output" : undefined}>
          {t("本次對話")}
        </h2>
        <button
          type="button"
          className="plain"
          disabled={busy}
          onClick={onClear}
        >
          {t("清除對話")}
        </button>
      </div>
      <small>{t("對話只在本頁保留。更換職位、人選或面試段落後會清除。")}</small>
      {turns.map((turn, i) => (
        <details key={i} className="assist-turn" open={i === turns.length - 1}>
          <summary>
            <span>
              {t("第 {number} 輪", { number: i + 1 })} · {turn.provider} ·{" "}
              {turn.model}
            </span>
            <strong>{turn.question}</strong>
          </summary>
          {turn.verify && (
            <>
              <p className="assist-explain">
                {t(
                  isInterviewWorkflow(turn.workflow)
                    ? "模型從引文挑選重點及追問方向。問題和聆聽重點使用預設問法，請按原文調整。"
                    : "通話提示來自所選紀錄。通話前請核對引文，再選用合適的追問。",
                )}
              </p>
              <CopyNotes turn={turn} busy={busy} onExpired={onExpired} />
            </>
          )}
          <div className="assist-pair">
            {turn.subjects.map((subject) => (
              <section key={subject.id}>
                <h3>
                  {subject.id === "J"
                    ? subject.name
                    : subject.id + " · " + subject.name}
                </h3>
                {turn.rows
                  .filter((r) => r.subject === subject.id)
                  .map((row, j) => (
                    <div className="assist-answer" key={j}>
                      {row.partial && <small>{t("依據已選摘錄")}</small>}
                      {isOperationalWorkflow(turn.workflow) && (
                        <strong>{t("通話提示")}</strong>
                      )}
                      {!isInterviewWorkflow(turn.workflow) &&
                        row.answer !== row.quote && <p>{row.answer}</p>}
                      <blockquote>
                        <Link
                          {...row.link}
                          className="assist-cite"
                          target="_blank"
                          rel="noreferrer"
                          aria-label={t("開啟引用 {id}", { id: row.source })}
                        >
                          {citation(row)} ↗
                        </Link>{" "}
                        {row.quote}
                      </blockquote>
                      <strong>
                        {t(
                          isInterviewWorkflow(turn.workflow)
                            ? "面試問題"
                            : "建議追問",
                        )}
                      </strong>
                      <p>{row.question}</p>
                      {row.questionContext && (
                        <p className="assist-cue">
                          <Link
                            {...row.questionContext.link}
                            className="assist-cite"
                            target="_blank"
                            rel="noreferrer"
                          >
                            {t("追問所用的職位簡介")} ·{" "}
                            {citation(row.questionContext)} ↗
                          </Link>
                        </p>
                      )}
                      {isInterviewWorkflow(turn.workflow) && (
                        <p className="assist-cue">
                          <strong>{t("聆聽重點")}</strong> · {row.answer}
                        </p>
                      )}
                      <button
                        type="button"
                        className="light"
                        disabled={busy}
                        onClick={() => onFollow(row)}
                      >
                        {t("根據 {id} 追問", { id: row.source })}
                      </button>
                    </div>
                  ))}
              </section>
            ))}
          </div>
          {turn.workflow === "placement-check-in" ? (
            <Link
              view="followup"
              params={{ id: turn.verify.opening, task: turn.verify.taskId }}
            >
              {t("返回這項跟進")}
            </Link>
          ) : turn.workflow === "client-intake" ? (
            <Link view="opening" params={{ id: turn.verify.opening }}>
              {t("返回職位")}
            </Link>
          ) : (
            <small>{t("請按引用核對原文，並由招聘團隊作決定。")}</small>
          )}
        </details>
      ))}
    </section>
  );
}

const blank = { id: "" };
const examples = [
  "職位要求中有哪些細節需要先向客戶確認？",
  "哪些工作經驗有具體事例支持？下次面試應該怎樣追問？",
  "請按同一項職位要求，並列兩人的相關經驗和仍待核實的資料。",
];

const guidance = {
  "client-intake": {
    description:
      "分開核對客戶的職位要求、團隊的招聘名額紀錄和下一步，準備與客戶確認細節。",
    focus: "例如先釐清哪項工作最急切",
    outcome:
      "預覽會顯示本機通話提示。選擇模型後，可為每項資料草擬一條向客戶提出的問題。",
  },
  "placement-check-in": {
    description: "只核對所選跟進事項和安置日期。這次通話不會使用履歷或逐字稿。",
    focus: "例如確認還需要甚麼支援",
    outcome:
      "預覽本機通話提示，或請模型草擬追問。助理不會聯絡任何人或更改跟進狀態。",
  },
  "interview-prep": {
    description:
      "選擇一位候選人，分開核對職位要求及個人經驗。你也可以加入一節已覆核的逐字稿。",
    focus: "例如核實個人分工或核對方法",
    outcome:
      "按引文準備情境題和經驗追問，每題附有聆聽重點。沒有候選人資料時只根據職位擬題。",
  },
  "interview-debrief": {
    description:
      "選擇一節已覆核的逐字稿。只使用已確認為候選人所說的話，不包括履歷、職位要求、面試官或身分未確認的發言。",
    focus: "例如跟進候選人可以親自確認的結果",
    outcome:
      "按發言時間整理引文、跟進問題和聆聽重點。按引用可回到當時的逐字稿版本和錄音位置。",
  },
};

function GuidedGuide({ workflow }) {
  const guide = guidance[workflow];
  return (
    <div className="assist-guide">
      <h2>{t(workflows[workflow])}</h2>
      <p>{t(guide.description)}</p>
      <h3>{t("準備通話筆記")}</h3>
      <p>{t(guide.outcome)}</p>
      <small>{t("請先預覽原文，確認分享權限後才使用模型。")}</small>
    </div>
  );
}

export default function Assistant({ q = {} }) {
  const menu = useLookup({});
  const [workflow, setWorkflow] = useState(
    Object.hasOwn(workflows, q.workflow) ? q.workflow : "free",
  );
  const operating = isOperationalWorkflow(workflow);
  const guided = isInterviewWorkflow(workflow);
  const checkIn = workflow === "placement-check-in";
  const debrief = workflow === "interview-debrief";
  const [opening, setOpening] = useState(q.opening || "");
  const taskId = checkIn && opening === q.opening ? q.task : undefined;
  const scope = useLookup(
    opening ? { opening, ...(operating && { workflow }) } : null,
  );
  const [a, setA] = useState(() =>
    operating
      ? blank
      : {
          id: q.person || "",
          ...(debrief &&
            q.interview && {
              interview: {
                id: q.interview,
                part: Number(q.part ?? 0),
                version: Number(q.revision),
              },
            }),
        },
  );
  const [b, setB] = useState(blank);
  const firstPassages = usePassages(opening, scope.data?.people, a, guided);
  const secondPassages = usePassages(opening, scope.data?.people, b, false);
  const [interviewTurns, setInterviewTurns] = useState();
  const [question, setQuestion] = useState("");
  const [provider, setProvider] = useState("");
  const [model, setModel] = useState("");
  const [preview, setPreview] = useState(null);
  const [sections, setSections] = useState({});
  const [evidenceKind, setEvidenceKind] = useState("all");
  const [turns, setTurns] = useState([]);
  const [focus, setFocus] = useState(null);
  const [answered, setAnswered] = useState(false);
  const [localPrompt, setLocalPrompt] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [interviewConsent, setInterviewConsent] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const current = useRef(null);
  useEffect(() => {
    // A restored back/forward cache entry must not show a former session.
    const restore = (event) => {
      if (event.persisted) location.reload();
    };
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("pageshow", restore);
      current.current?.abort();
    };
  }, []);

  function clear(keepPreview = false) {
    if (!keepPreview) setPreview(null);
    setLocalPrompt(false);
    setAnswered(false);
    setError("");
    setConfirmed(false);
    setInterviewConsent(false);
  }

  function resetConversation() {
    clear();
    setTurns([]);
    setFocus(null);
    setSections({});
    setEvidenceKind("all");
    setQuestion(
      !turns.length && !focus && examples.some((text) => t(text) === question)
        ? question
        : "",
    );
  }

  function switchTask(next) {
    resetConversation();
    setInterviewTurns(undefined);
    setQuestion("");
    setWorkflow(next);
    setA(isOperationalWorkflow(next) ? blank : { id: a.id });
    setB(blank);
  }

  function expired() {
    current.current?.abort();
    resetConversation();
    setError(t("資料或查閱權限已變更，請重新預覽。"));
  }

  useEffect(() => {
    const ids = [a.interview?.id, b.interview?.id].filter(Boolean);
    if (!ids.length || typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("talent-interviews");
    channel.onmessage = (event) => {
      if (ids.includes(event.data)) {
        expired();
        setInterviewTurns(undefined);
        setA(blank);
        setB(blank);
      }
    };
    return () => channel.close();
  }, [a.interview?.id, b.interview?.id]);

  function follow(row) {
    const next = { id: row.source, quote: row.quote, pin: row.pin };
    setQuestion(row.question);
    setFocus(next);
    setEvidenceKind(row.evidenceKind);
    run("preview", {
      question: row.question,
      focus: next,
      evidenceKind: row.evidenceKind,
    });
  }

  function chooseSection(id, section) {
    const next = { ...sections, [id]: section };
    setSections(next);
    setFocus(null);
    setTurns([]);
    const prompt = guided && focus ? "" : question;
    setQuestion(prompt);
    run("preview", { question: prompt, focus: null, sections: next });
  }

  function chooseTurn(id, include) {
    const selected = preview.sources
      .filter(
        (s) => s.kind === "interview" && (s.id === id ? include : !s.omitted),
      )
      .map((s) => s.id);
    setInterviewTurns(selected);
    // Reflect the checkbox immediately, but withhold confirmation until the
    // server has rebuilt and pinned the new selection.
    setPreview({
      ...preview,
      canSend: false,
      noCandidateTurns: selected.length === 0,
      sources: preview.sources.map((s) =>
        s.id === id ? { ...s, omitted: !include, localOnly: !include } : s,
      ),
    });
    setTurns([]);
    setFocus(null);
    run("preview", {
      question,
      focus: null,
      interviewTurns: selected,
      restoreTurn: id,
    });
  }

  async function run(action, draft = { question, focus }) {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setBusy(action);
    clear(action === "ask" || !!draft.restoreTurn);
    try {
      const payload = {
        action,
        workflow,
        taskId,
        opening,
        people: [a, b].filter((p) => p.id),
        language: language(),
        question: draft.question,
        sections: draft.sections ?? sections,
        interviewTurns: draft.interviewTurns ?? interviewTurns,
        evidenceKind: draft.evidenceKind ?? evidenceKind,
        ...(draft.focus && { focus: draft.focus }),
      };
      if (action === "ask") {
        Object.assign(payload, {
          token: preview.token,
          provider,
          model,
          ...(provider === "bedrock" && { region: selected.region }),
          confirm: confirmed,
          interviewConsent,
        });
        const { approval } = await request(
          "",
          { ...payload, action: "authorize" },
          controller.signal,
        );
        payload.approval = approval;
      }
      const data = await request("", payload, controller.signal);
      if (action === "ask") {
        const turn = completedTurn(preview, data, selected, payload);
        setTurns((previous) => [...previous, turn]);
        setAnswered(true);
      } else setPreview(data);
      requestAnimationFrame(() =>
        document
          .getElementById(
            draft.restoreTurn
              ? "assist-include-" + draft.restoreTurn
              : "assist-output",
          )
          ?.focus(),
      );
    } catch (e) {
      if (draft.restoreTurn) setPreview(null);
      if (
        debrief &&
        action === "ask" &&
        e.status === 502 &&
        !controller.signal.aborted
      ) {
        // A rejected reply remains an error. This static local aid does not
        // enter the model conversation, clipboard or subsequent requests.
        setLocalPrompt(true);
        requestAnimationFrame(() =>
          document.getElementById("assist-local-prompt")?.focus(),
        );
      }
      if ([401, 403, 404, 409].includes(e.status)) resetConversation();
      setError(
        e.name === "AbortError"
          ? t("已停止等候。已發出的要求仍可能產生費用。")
          : e.message,
      );
    } finally {
      current.current = null;
      setBusy("");
    }
  }

  if (!menu.data) return <ErrorOrLoading result={menu} />;
  const { openings, providers } = menu.data;
  const selected = providers.find((p) => p.id === provider);
  const people = scope.data?.people || [];
  const eligible = debrief ? people.filter((p) => p.applied) : people;
  const canPreview =
    scope.data &&
    (!guided || eligible.some((p) => p.id === a.id)) &&
    (!guided || !a.interview || !!firstPassages.selected) &&
    (!debrief || !!a.interview) &&
    (!checkIn || !!taskId);
  const count = a.id ? (b.id ? 2 : 1) : 0;
  const transcript = preview?.sources.some(
    (s) => s.kind === "interview" && !s.localOnly,
  );
  const ready = selected?.configured && !!model && preview?.canSend;
  return (
    <div className="assistant">
      <h1>{t("招聘助理")}</h1>
      <p className="sub">
        {t(
          debrief
            ? "按已覆核的候選人發言準備追問，並隨時回到錄音核對。"
            : operating
              ? "根據工作區紀錄準備通話，並核對需要跟進的細節。"
              : "核對職位要求和候選人的工作經驗，為下一次面談準備問題。",
        )}
      </p>
      {!openings.length ? (
        <Note>
          {t("暫時沒有可查看的職位。請先新增職位，或請主管授予查閱權限。")}
        </Note>
      ) : (
        <div className="assist-layout">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run("preview");
            }}
          >
            <fieldset disabled={!!busy}>
              <legend>{t("選擇資料")}</legend>
              <Field label={t("助理工作")}>
                <select
                  value={workflow}
                  onChange={(event) => switchTask(event.target.value)}
                >
                  {Object.entries(workflows).map(([id, label]) => (
                    <option key={id} value={id}>
                      {t(label)}
                    </option>
                  ))}
                </select>
              </Field>
              {checkIn && (
                <div>
                  {!taskId && <small>{t("請從待辦跟進選擇一項通話。")}</small>}
                  <Link view="work">{t("選擇跟進事項")}</Link>
                </div>
              )}
              <Field label={t("職位")}>
                <select
                  disabled={checkIn}
                  required
                  value={opening}
                  onChange={(e) => {
                    resetConversation();
                    setOpening(e.target.value);
                    setInterviewTurns(undefined);
                    setA(blank);
                    setB(blank);
                  }}
                >
                  <option value="">{t("選擇職位")}</option>
                  {openings.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.title} · {o.ref || o.id.slice(-6)}
                    </option>
                  ))}
                </select>
              </Field>
              {opening && !scope.data ? (
                <ErrorOrLoading result={scope} />
              ) : null}
              {!operating && scope.data && !eligible.length && (
                <small>
                  {t(
                    guided
                      ? "這個職位暫時沒有可用的候選人。"
                      : "未有可選候選人。你仍可核對職位要求。",
                  )}
                </small>
              )}
              {!operating && !!eligible.length && (
                <>
                  <Person
                    alias="A"
                    passages={firstPassages}
                    workflow={workflow}
                    {...{ opening, people }}
                    value={a}
                    exclude={b.id}
                    onChange={(v) => {
                      resetConversation();
                      setInterviewTurns(undefined);
                      setA(v);
                      if (!v.id) setB(blank);
                    }}
                  />
                  {!guided && a.id && people.length > 1 && (
                    <Person
                      alias="B"
                      passages={secondPassages}
                      {...{ opening, people }}
                      value={b}
                      exclude={a.id}
                      onChange={(v) => {
                        resetConversation();
                        setB(v);
                      }}
                    />
                  )}
                </>
              )}
              {workflow === "free" && a.id && (
                <Field label={t("資料來源範圍")}>
                  <select
                    value={evidenceKind}
                    onChange={(event) => {
                      const kind = event.target.value;
                      resetConversation();
                      setEvidenceKind(kind);
                    }}
                  >
                    {Object.entries(evidenceKinds).map(([kind, label]) => (
                      <option key={kind} value={kind}>
                        {t(label)}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {focus && (
                <div className="assist-focus">
                  <Field label={t("引文 {id}（可截短）", { id: focus.id })}>
                    <textarea
                      rows={3}
                      value={focus.quote}
                      required
                      maxLength={400}
                      onChange={(e) => {
                        clear();
                        setFocus({ ...focus, quote: e.target.value });
                      }}
                    />
                  </Field>
                  <small>
                    {t(
                      workflow === "free"
                        ? "請保留原文的連續字句。追問只會用這段引文和相關職位要求。"
                        : "請保留原文的連續字句。這次追問只使用所選引文。",
                    )}
                  </small>
                  <button
                    type="button"
                    className="plain"
                    onClick={() => {
                      clear();
                      setFocus(null);
                      if (guided) setQuestion("");
                    }}
                  >
                    {t("移除引文")}
                  </button>
                </div>
              )}
              <Field label={t("想核實甚麼？（選填）")}>
                <textarea
                  maxLength={800}
                  rows={4}
                  value={question}
                  placeholder={t(guidance[workflow]?.focus ?? examples[count])}
                  onChange={(e) => {
                    clear();
                    setQuestion(e.target.value);
                  }}
                />
              </Field>
              <button disabled={!canPreview}>
                {t(busy === "preview" ? "資料讀取中…" : "預覽本機資料")}
              </button>
              <small>
                {t(
                  "預覽只在工作區內進行。請勿在問題輸入姓名、聯絡資料或機密內容。",
                )}
              </small>
            </fieldset>
            <fieldset disabled={!!busy}>
              <legend>{t("處理方式")}</legend>
              <Field label={t("供應商")}>
                <select
                  value={provider}
                  onChange={(e) => {
                    const id = e.target.value;
                    clear(true);
                    setProvider(id);
                    setModel(
                      providers.find((p) => p.id === id)?.models[0] || "",
                    );
                  }}
                >
                  <option value="">{t("只在本機核對")}</option>
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {providerLabel(p)}
                      {p.demoLocalOnly
                        ? t("（已停用）")
                        : p.configured
                          ? ""
                          : t("（未設定）")}
                    </option>
                  ))}
                </select>
              </Field>
              {selected && (
                <Field label={t("模型")}>
                  <select
                    value={model}
                    onChange={(e) => {
                      clear(true);
                      setModel(e.target.value);
                    }}
                  >
                    {selected.models.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {providers.some((p) => p.demoLocalOnly) ? (
                <small>
                  {t("這個工作區只供本機核對，已停用所有 AI 供應商。")}
                </small>
              ) : scope.data && !scope.data.canSend ? (
                <small>
                  {t("你可在本機查看資料。只有職位管理人員可傳送至供應商。")}
                </small>
              ) : selected && !selected.configured ? (
                <small>
                  {selected.id === "qwen"
                    ? t(
                        "伺服器尚未設定有效的自託管 Qwen 服務。仍可使用本機資料。",
                      )
                    : t("此供應商尚未設定金鑰。你可繼續在本機核對資料。")}
                </small>
              ) : selected?.id === "bedrock" ? (
                <small>
                  {t(
                    "資料會傳送至 Amazon Bedrock 的 {region} 地區。請先核對摘錄和分享權限。",
                    { region: selected.region },
                  )}
                </small>
              ) : selected?.id === "qwen" ? (
                <small>
                  {t(
                    "資料會傳送至機構指定的 Qwen 伺服器。請先核對摘錄和分享權限。",
                  )}
                </small>
              ) : !providers.some((p) => p.configured) ? (
                <small>
                  {t("尚未設定 AI 供應商，仍可在本機並列資料和開啟原文。")}
                </small>
              ) : (
                <small>
                  {t("選擇模型不會自動傳送資料。每次傳送均須另行確認。")}
                </small>
              )}
            </fieldset>
          </form>
          <section className="assist-review" aria-label={t("核對資料")}>
            {preview && !answered && (
              <Evidence
                preview={preview}
                answered={false}
                onSection={chooseSection}
                onTurn={chooseTurn}
                busy={!!busy}
              />
            )}
            {!preview && !turns.length && workflow !== "free" && (
              <GuidedGuide workflow={workflow} />
            )}
            {!preview && !turns.length && workflow === "free" && (
              <div className="assist-guide">
                <h2>{t("可以怎樣問？")}</h2>
                <p>
                  {t(
                    "先選擇職位。你可加入一至兩位候選人，並自行選擇已覆核的逐字稿段落。",
                  )}
                </p>
                {examples.map((text, index) => (
                  <button
                    className="light"
                    type="button"
                    key={text}
                    disabled={!!busy}
                    onClick={() => {
                      if (index < 2) {
                        switchTask(
                          index === 0 ? "client-intake" : "interview-prep",
                        );
                        return;
                      }
                      clear();
                      setQuestion(t(text));
                    }}
                  >
                    <strong>
                      {t(["核對職位", "準備面試", "比較兩人經驗"][index])}
                    </strong>
                    <span>{t(text)}</span>
                  </button>
                ))}
                <small>
                  {t(
                    "AI 只協助整理資料和擬定問題。評選和聘用決定由招聘團隊負責。",
                  )}
                </small>
              </div>
            )}
            {ready && !answered && (
              <div className="assist-approval">
                <h3>
                  {t("傳送至 {provider}", {
                    provider: providerLabel(selected),
                  })}{" "}
                  · {model}
                </h3>
                <p>
                  {t(
                    "只傳送上方問題、代號及可分享的摘錄。標示「只限本機查閱」的發言不會送出。請先核對個人或機密資料。供應商可能收費。",
                  )}
                </p>
                {!!turns.length && (
                  <small>{t("這次不會傳送其他對話內容。")}</small>
                )}
                <label>
                  <input
                    type="checkbox"
                    disabled={!!busy}
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  {t("我已核對內容，並獲准傳送上述資料。")}
                </label>
                {transcript && (
                  <label>
                    <input
                      type="checkbox"
                      disabled={!!busy}
                      checked={interviewConsent}
                      onChange={(e) => setInterviewConsent(e.target.checked)}
                    />
                    {t("我已另獲同意向此供應商傳送所選逐字稿。")}
                  </label>
                )}
                <button
                  type="button"
                  disabled={
                    !!busy || !confirmed || (transcript && !interviewConsent)
                  }
                  onClick={() => run("ask")}
                >
                  {t(busy === "ask" ? "正在整理…" : "交給 AI 整理")}
                </button>
              </div>
            )}
            {busy === "ask" && (
              <button
                type="button"
                className="light"
                onClick={() => current.current?.abort()}
              >
                {t("停止等候")}
              </button>
            )}
            <Note error>{error}</Note>
            {localPrompt && (
              <div
                className="assist-question"
                id="assist-local-prompt"
                tabIndex={-1}
              >
                <strong>{t("本機提示 · 未有可核實的 AI 回覆")}</strong>
                <p>
                  {t(
                    "可否說明你親自負責的部分，以及哪些細節需要向其他人核實？",
                  )}
                </p>
                <small>
                  {t(
                    "這是預設的澄清問題。請對照錄音核實分工。系統不會自動重試。",
                  )}
                </small>
              </div>
            )}
            {!!turns.length && (
              <Conversation
                {...{ turns, answered }}
                busy={!!busy}
                onFollow={follow}
                onClear={resetConversation}
                onExpired={expired}
              />
            )}
            {preview && answered && (
              <Evidence
                preview={preview}
                answered
                onSection={chooseSection}
                busy={!!busy}
              />
            )}
          </section>
        </div>
      )}
    </div>
  );
}
