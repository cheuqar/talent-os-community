"use client";
import { t, quantity } from "./i18n.js";
import { useState } from "react";
import {
  attachmentUrl,
  time,
  ErrorOrLoading,
  Field,
  Form,
  Link,
  Note,
  send,
  txt,
  url,
  useData,
} from "./common";

function ProfileFields({ person = {} }) {
  return (
    <>
      <Field
        label={t("人才姓名")}
        name="name"
        defaultValue={person.originalText?.name ?? person.name}
        readOnly={person.canRename === false}
        required
        maxLength={500}
      />
      <Field
        label={t("專業簡介")}
        name="headline"
        defaultValue={person.originalText?.headline ?? person.headline}
        maxLength={300}
      />
      <Field label={t("履歷摘要")}>
        <textarea
          name="background"
          defaultValue={person.originalText?.background ?? person.background}
          maxLength={8000}
          rows={4}
        />
      </Field>
    </>
  );
}

function CvUpload({ person, reload }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [stale, setStale] = useState(false);
  const [restore, setRestore] = useState(null);
  const current = person.cvVersion;
  const history = person.cvHistory;
  const endpoint = attachmentUrl("cv", person.id);
  const blocked = busy || stale;

  async function save({ form, source }) {
    if (blocked) return;
    setBusy(true);
    setMessage("");
    setError(false);
    try {
      const headers = { "X-CV-Version": String(current) };
      const options = { method: "POST", headers };
      if (form) {
        const file = new FormData(form).get("cv");
        if (!file?.size) throw new Error(t("請選擇 PDF 履歷。"));
        if (file.size > 10 * 1024 * 1024)
          throw new Error(t("履歷檔案上限為 10 MB。"));
        headers["Content-Type"] = "application/pdf";
        headers["X-File-Name"] = encodeURIComponent(file.name);
        options.body = file;
      }
      const res = await fetch(
        form ? endpoint : endpoint + "&restore=" + source,
        options,
      );
      if (res.status === 409) setStale(true);
      const result = await res.json();
      if (!res.ok) throw new Error(result.error);
      form?.reset();
      setRestore(null);
      setMessage(
        form
          ? t("已儲存履歷。")
          : t("已將 v{source} 還原為 v{next}。", {
              source,
              next: result.version,
            }),
      );
      reload();
    } catch (err) {
      setError(true);
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {person.filename && (
        <div className="row-links" style={{ overflowWrap: "anywhere" }}>
          <a
            className="button light"
            href={endpoint + "&version=" + current}
            download
          >
            {t("下載履歷 · ")}
            {person.filename}
          </a>
          <small>{t("目前版本 v{version}", { version: current })}</small>
        </div>
      )}
      <details>
        <summary>
          {person.filename ? t("更換 PDF 履歷") : t("上載 PDF 履歷")}
        </summary>
        <form
          key={current}
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            save({ form: e.currentTarget });
          }}
        >
          {current > 0 && <p>{t("上載新履歷後仍可下載或還原舊版本。")}</p>}
          <Field
            label={t("選擇 PDF（最多 10 MB）")}
            name="cv"
            type="file"
            accept="application/pdf,.pdf"
            disabled={blocked}
            required
          />
          <div className="actions">
            <button disabled={blocked}>
              {busy ? t("處理中…") : t("儲存履歷")}
            </button>
          </div>
        </form>
      </details>
      {history.length > 0 && (
        <details>
          <summary>
            {t("履歷版本紀錄（{count} 份舊檔）", { count: history.length })}
          </summary>
          <ul className="person-apps" style={{ overflowWrap: "anywhere" }}>
            {history.map(({ version, filename, archivedAt }) => (
              <li key={version}>
                <div>
                  <a href={endpoint + "&version=" + version} download>
                    {t("下載 v{version} · {filename}", { version, filename })}
                  </a>
                  <small>
                    {t("封存於 {date}", { date: time(archivedAt) })}
                  </small>
                </div>
                {restore?.version === version &&
                restore.expected === current ? (
                  <div>
                    <p>
                      {t(
                        "將 v{source} 另存為 v{next}，並保留目前的 v{current}。",
                        {
                          source: version,
                          next: current + 1,
                          current,
                        },
                      )}
                    </p>
                    <div className="row-links">
                      <button
                        disabled={blocked}
                        onClick={() => save({ source: version })}
                      >
                        {t("確認還原")}
                      </button>
                      <button
                        className="light"
                        disabled={busy}
                        onClick={() => setRestore(null)}
                      >
                        {t("取消還原")}
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    className="light"
                    disabled={blocked}
                    onClick={() => setRestore({ version, expected: current })}
                  >
                    {t("還原 v{version}", { version })}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      <Note error={error}>{message}</Note>
      {stale && (
        <button
          className="light"
          onClick={() => {
            setStale(false);
            setRestore(null);
            setMessage("");
            reload();
          }}
        >
          {t("重新載入履歷版本")}
        </button>
      )}
    </>
  );
}

function Person({ id, query }) {
  const [revision, refresh] = useState(0),
    result = useData("talent", { id }, revision);
  const p = result.data,
    reload = () => refresh((n) => n + 1);
  return (
    <>
      <div className="crumb">
        <Link view="talents" params={{ q: query.q, page: query.page }}>
          {t("人才名冊")}
        </Link>
      </div>
      {!p ? (
        <ErrorOrLoading result={result} />
      ) : (
        <>
          <h1>{p.name}</h1>
          {p.headline && <p className="profile-headline">{p.headline}</p>}
          {p.background && (
            <section>
              <h2>{t("履歷摘要")}</h2>
              <p className="profile-bio">{p.background}</p>
            </section>
          )}
          {p.curated && <CvUpload person={p} reload={reload} />}
          <h2>{t("職位申請及歷程")}</h2>
          {p.applications.length ? (
            <ul className="person-apps">
              {p.applications.map((a) => (
                <li key={a.id}>
                  <div>
                    <Link view="opening" params={{ id: a.opening }}>
                      {a.title}
                    </Link>
                    {a.clientName && <small>{a.clientName}</small>}
                    {a.rounds.map((r) => (
                      <small key={r.number}>
                        {t("第 ")}
                        {r.number}
                        {t(" 輪")}
                        {r.active ? "" : t("（已結束）")} ·{" "}
                        {txt[r.stage] || r.stage}
                        {r.revision ? t(" · 聘書 v") + r.revision : ""}
                        {r.date && " · " + r.date}
                      </small>
                    ))}
                  </div>
                  <div className="row-links">
                    <Link
                      view="interviews"
                      params={{ opening: a.opening, person: p.id }}
                    >
                      {t("面試紀錄")}
                    </Link>
                    <Link
                      view="assistant"
                      params={{
                        opening: a.opening,
                        person: p.id,
                        workflow: "interview-prep",
                      }}
                    >
                      {t("準備面試")}
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">
              {t("暫無可見的職位申請。可在職位的「申請與聘書」選取這位人才。")}
            </p>
          )}
          {p.canClaim && (
            <Form
              submit={t("建立我的人才檔案")}
              run={async (_, key) => {
                await send("claimTalent", p.id, {}, key);
                reload();
              }}
            >
              <p>
                {t("你曾登記這位候選人，建立人才檔案後可補充履歷及專業背景。")}
              </p>
            </Form>
          )}
          {p.curated && (
            <>
              <details>
                <summary>{t("編輯人才檔案")}</summary>
                <Form
                  onConflict={reload}
                  run={async (d, key) => {
                    await send("editTalent", p.id, d, key, p.profileVersion);
                    reload();
                  }}
                >
                  <ProfileFields key={p.profileVersion} person={p} />
                </Form>
              </details>
            </>
          )}
        </>
      )}
    </>
  );
}

export default function Talents({ q }) {
  const result = useData(q.person ? "" : "talents", {
    q: q.q || "",
    page: q.page || 1,
  });
  if (q.person) return <Person id={q.person} query={q} />;
  const data = result.data;
  return (
    <>
      <h1>{t("人才名冊")}</h1>
      <form className="filters">
        <input type="hidden" name="view" value="talents" />
        <Field
          label={t("搜尋人才")}
          name="q"
          type="search"
          defaultValue={q.q}
          placeholder={t("姓名、技能、客戶或職位")}
        />
        <button>{t("搜尋")}</button>
        {q.q && <Link view="talents">{t("清除搜尋")}</Link>}
      </form>
      {!data ? (
        <ErrorOrLoading result={result} />
      ) : (
        <>
          <div className="schedule-title">
            <h2>{q.q ? t("搜尋結果") : t("人才檔案")}</h2>
            <span>{quantity(data.total, "person")}</span>
          </div>
          {data.rows.length ? (
            <ul className="talent-directory">
              {data.rows.map((p) => (
                <li key={p.id}>
                  <div className="person-name">
                    <Link
                      view="talents"
                      params={{
                        person: p.id,
                        q: q.q,
                        page: data.page > 1 ? data.page : undefined,
                      }}
                    >
                      {p.name}
                    </Link>
                    <small>{p.headline || p.applications[0]?.title}</small>
                  </div>
                  <div className="person-roles">
                    {p.applications.slice(0, 2).map((a) => (
                      <small key={a.id}>
                        {[a.clientName, a.title].filter(Boolean).join(" · ")}
                      </small>
                    ))}
                    {p.applications.length > 2 && (
                      <small>
                        {t("另有")}
                        {p.applications.length - 2}
                        {t(" 個職位")}
                      </small>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">
              {q.q
                ? t("沒有相符的人才。請嘗試另一個姓名、技能或職位。")
                : t("暫無可見的人才。新增人才檔案，或在職位頁開立首個申請。")}
            </p>
          )}
          <div className="actions">
            {data.page > 1 && (
              <Link view="talents" params={{ q: q.q, page: data.page - 1 }}>
                {t("上一頁人才")}
              </Link>
            )}
            {data.page * data.size < data.total && (
              <Link view="talents" params={{ q: q.q, page: data.page + 1 }}>
                {t("下一頁人才")}
              </Link>
            )}
          </div>
          {data.canCreate && (
            <details>
              <summary>{t("新增人才檔案")}</summary>
              <Form
                submit={t("建立人才檔案")}
                run={async (d, key) => {
                  const person = await send("talent", "workspace", d, key);
                  location.assign(url("talents", { person: person.id }));
                }}
              >
                <ProfileFields />
              </Form>
            </details>
          )}
        </>
      )}
    </>
  );
}
