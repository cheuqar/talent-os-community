"use client";
import { useEffect, useRef, useState } from "react";
import {
  activeOrganization,
  ErrorOrLoading,
  Field,
  Link,
  Note,
} from "./common";
import { t, language } from "./i18n.js";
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
  return (
    Math.floor(seconds / 60) +
    ":" +
    String(Math.floor(seconds % 60)).padStart(2, "0")
  );
}

function Person({ alias, opening, people, exclude, value, onChange }) {
  const names = new Set();
  const duplicates = new Set();
  for (const p of people) {
    const key = p.name.toLocaleLowerCase();
    if (names.has(key)) duplicates.add(key);
    names.add(key);
  }
  const person = people.find((p) => p.id === value.id);
  const records = useLookup(
    person?.applied ? { opening, person: person.id } : null,
  );
  const interviews = records.data?.interviews;
  return (
    <div className="assist-person">
      <Field label={t("候選人 {alias}", { alias })}>
        <select
          value={value.id}
          onChange={(e) => onChange({ id: e.target.value })}
        >
          <option value="">
            {t(alias === "A" ? "只看職位要求" : "加入第二位作比較")}
          </option>
          {people
            .filter((p) => p.id !== exclude)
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
              value={value.interview ? JSON.stringify(value.interview) : ""}
              onChange={(e) =>
                onChange({
                  id: person.id,
                  interview: e.target.value ? JSON.parse(e.target.value) : null,
                })
              }
            >
              <option value="">{t("不包括逐字稿")}</option>
              {interviews.map(({ id, part, title, start, end }) => (
                <option
                  key={id + "-" + part}
                  value={JSON.stringify({ id, part })}
                >
                  {title || t("面談")} · {clock(start)}–{clock(end)} ·{" "}
                  {t("第 {part} 節", { part: part + 1 })}
                </option>
              ))}
            </select>
          </Field>
        ))}
    </div>
  );
}

function Source({ source }) {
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
      {source.localOnly && (
        <small className="assist-local-only">
          {t("只限本機查閱 · 未確認為候選人發言")}
        </small>
      )}
      <p>{text}</p>
      {shortened && (
        <small>{t("只包括首 8,000 字，請開啟原文查閱餘下內容。")}</small>
      )}
    </div>
  );
}

function Evidence({ preview, answered }) {
  const { sources, subjects, question, focus } = preview;
  return (
    <>
      <h2 tabIndex={-1} id={answered ? undefined : "assist-output"}>
        {t(answered ? "本機引用資料" : "本機資料預覽")}
      </h2>
      {!answered && (
        <>
          {focus && <strong>{t("追問 {id}", { id: focus })}</strong>}
          <p className="assist-question">{question}</p>
        </>
      )}
      <Source source={sources[0]} />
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
                  <Source source={item} key={item.id} />
                ))}
            </section>
          ))}
      </div>
    </>
  );
}

function providerLabel(provider) {
  return provider.id === "qwen" ? t("Qwen（自設伺服器）") : provider.label;
}

// Keep only the evidence actually quoted in a completed turn. Links belong to
// that turn, so an earlier A2 cannot point to a later preview's A2.
function completedTurn(preview, result, selected) {
  return {
    provider: providerLabel(selected),
    model: result.model,
    question: preview.question,
    subjects: preview.subjects,
    rows: result.rows.map((row) => {
      const { link, pin } = preview.sources.find((s) => s.id === row.source);
      return { ...row, link, pin };
    }),
  };
}

function Conversation({ turns, onFollow, onClear, busy, answered }) {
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
                      <p>{row.answer}</p>
                      <blockquote>
                        <Link
                          {...row.link}
                          className="assist-cite"
                          target="_blank"
                          rel="noreferrer"
                          aria-label={t("開啟引用 {id}", { id: row.source })}
                        >
                          {row.source} ↗
                        </Link>{" "}
                        {row.quote}
                      </blockquote>
                      <strong>{t("建議追問")}</strong>
                      <p>{row.question}</p>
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
          <small>{t("請按引用核對原文，並由招聘團隊作決定。")}</small>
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

export default function Assistant({ q = {} }) {
  const menu = useLookup({});
  const [opening, setOpening] = useState(q.opening || "");
  const scope = useLookup(opening ? { opening } : null);
  const [a, setA] = useState({ id: q.person || "" });
  const [b, setB] = useState(blank);
  const [question, setQuestion] = useState("");
  const [provider, setProvider] = useState("");
  const [model, setModel] = useState("");
  const [preview, setPreview] = useState(null);
  const [turns, setTurns] = useState([]);
  const [focus, setFocus] = useState(null);
  const [answered, setAnswered] = useState(false);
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
    setAnswered(false);
    setError("");
    setConfirmed(false);
    setInterviewConsent(false);
  }

  function resetConversation() {
    clear();
    setTurns([]);
    setFocus(null);
    setQuestion(
      !turns.length && !focus && examples.some((text) => t(text) === question)
        ? question
        : "",
    );
  }

  function follow(row) {
    const next = { id: row.source, quote: row.quote, pin: row.pin };
    setQuestion(row.question);
    setFocus(next);
    run("preview", { question: row.question, focus: next });
  }

  async function run(action, draft = { question, focus }) {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setBusy(action);
    clear(action === "ask");
    try {
      const payload = {
        action,
        opening,
        people: [a, b].filter((p) => p.id),
        language: language(),
        question: draft.question,
        ...(draft.focus && { focus: draft.focus }),
      };
      if (action === "ask") {
        Object.assign(payload, {
          token: preview.token,
          provider,
          model,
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
        const turn = completedTurn(preview, data, selected);
        setTurns((previous) => [...previous, turn]);
        setAnswered(true);
      } else setPreview(data);
      requestAnimationFrame(() =>
        document.getElementById("assist-output")?.focus(),
      );
    } catch (e) {
      if (e.status === 401 || e.status === 403) resetConversation();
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
  const count = a.id ? (b.id ? 2 : 1) : 0;
  const transcript = preview?.sources.some(
    (s) => s.kind === "interview" && !s.localOnly,
  );
  const ready = selected?.configured && !!model && preview?.canSend;
  return (
    <div className="assistant">
      <h1>{t("招聘助理")}</h1>
      <p className="sub">
        {t("核對職位要求和候選人的工作經驗，為下一次面談準備問題。")}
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
              <Field label={t("職位")}>
                <select
                  required
                  value={opening}
                  onChange={(e) => {
                    resetConversation();
                    setOpening(e.target.value);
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
              {scope.data && !people.length && (
                <small>{t("未有可選候選人。你仍可核對職位要求。")}</small>
              )}
              {!!people.length && (
                <>
                  <Person
                    alias="A"
                    {...{ opening, people }}
                    value={a}
                    exclude={b.id}
                    onChange={(v) => {
                      resetConversation();
                      setA(v);
                      if (!v.id) setB(blank);
                    }}
                  />
                  {a.id && people.length > 1 && (
                    <Person
                      alias="B"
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
                      "請保留原文的連續字句。追問只會用這段引文和相關職位要求。",
                    )}
                  </small>
                  <button
                    type="button"
                    className="plain"
                    onClick={() => {
                      clear();
                      setFocus(null);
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
                  placeholder={t(examples[count])}
                  onChange={(e) => {
                    clear();
                    setQuestion(e.target.value);
                  }}
                />
              </Field>
              <button disabled={!scope.data}>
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
              <Evidence preview={preview} answered={false} />
            )}
            {!preview && !turns.length && (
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
            {!!turns.length && (
              <Conversation
                {...{ turns, answered }}
                busy={!!busy}
                onFollow={follow}
                onClear={resetConversation}
              />
            )}
            {preview && answered && <Evidence preview={preview} answered />}
          </section>
        </div>
      )}
    </div>
  );
}
