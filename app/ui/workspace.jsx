"use client";
import { useState, useEffect } from "react";
import {
  Link,
  Icon,
  Field,
  Form,
  Note,
  api,
  useData,
  ErrorOrLoading,
} from "./common";
import {
  Portfolio,
  Management,
  Work,
  Followup,
  Reports,
  Intake,
} from "./portfolio";
import Documents from "./documents";
import Opening from "./opening";
const nav = [
  ["portfolio", "客戶與職位"],
  ["talents", "人才名冊"],
  ["work", "待辦跟進"],
  ["report", "招聘報表"],
  ["documents", "客戶及職位文件"],
  ["manage", "客戶管理"],
];
function OrganizationPicker({ profiles, active }) {
  if (!profiles.length) return null;
  return (
    <label className="org-picker">
      所屬機構
      <select
        value={active}
        onChange={(e) => location.assign("/org/" + e.target.value)}
      >
        {profiles.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  );
}
function TalentList() {
  const result = useData("people");
  return (
    <>
      <h1>人才名冊</h1>
      {result.data ? (
        <>
          <p>{result.data.length} 位可見人才</p>
          <ul className="rows">
            {result.data.map((p) => (
              <li key={p.id}>
                {p.headline || p.background ? (
                  <details>
                    <summary>
                      {p.name}
                      {p.headline && <small>{p.headline}</small>}
                    </summary>
                    <p style={{ whiteSpace: "pre-line" }}>
                      {p.background || p.headline}
                    </p>
                  </details>
                ) : (
                  p.name
                )}
              </li>
            ))}
          </ul>
          {!result.data.length && (
            <p>此機構暫無可見人才。可從職位頁新增候選人。</p>
          )}
        </>
      ) : (
        <ErrorOrLoading result={result} />
      )}
    </>
  );
}
function Login({ onLogin, picker }) {
  return (
    <main className="sign">
      <div className="brand">
        <i /> Talent OS
      </div>
      <h1>登入招聘工作區</h1>
      {picker}
      <Form
        submit="登入"
        run={async (d) => {
          await api("", {}, { action: "login", ...d });
          onLogin();
        }}
      >
        <Field
          label="帳戶"
          name="user"
          autoComplete="username"
          required
          autoFocus
        />
        <Field
          label="密碼"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </Form>
    </main>
  );
}
export default function Workspace({ profiles = [], active = "" }) {
  const picker = <OrganizationPicker profiles={profiles} active={active} />;
  const [me, setMe] = useState(undefined),
    [q, setQ] = useState({}),
    [error, setError] = useState("");
  async function session() {
    try {
      setMe(await api("me"));
    } catch (e) {
      if (e.status === 401) setMe(null);
      else setError(e.message);
    }
  }
  useEffect(() => {
    setQ(Object.fromEntries(new URLSearchParams(location.search)));
    session();
  }, []);
  if (error) return <Note error>{error}</Note>;
  if (me === undefined) return <p className="loading">載入工作區…</p>;
  if (!me) return <Login onLogin={session} picker={picker} />;
  const view = q.view || "portfolio",
    area =
      view === "followup"
        ? "work"
        : nav.some(([v]) => v === view)
          ? view
          : "portfolio";
  return (
    <div className="shell">
      <aside>
        <a className="brand" href={active ? "/org/" + active : "/"}>
          <i />
          Talent OS
        </a>
        <span className="edition">Community Edition</span>
        {picker}
        <nav aria-label="主要導覽">
          {nav.map(([v, l]) => (
            <Link
              key={v}
              view={v}
              aria-current={area === v ? "page" : undefined}
            >
              <Icon name={v} />
              {l}
            </Link>
          ))}
        </nav>
        <div className="identity">
          <strong>{me.name}</strong>
          <button
            className="plain"
            onClick={async () => {
              await api("", {}, { action: "logout" });
              location.replace(location.pathname);
            }}
          >
            登出
          </button>
        </div>
      </aside>
      <main className="desk">
        <header className="top">
          <span>招聘工作區</span>
          <span>香港時間</span>
        </header>
        {view === "documents" ? (
          <Documents />
        ) : view === "talents" ? (
          <TalentList />
        ) : view === "opening" ? (
          <Opening id={q.id} />
        ) : view === "manage" ? (
          <Management me={me} />
        ) : view === "work" ? (
          <Work me={me} q={q} />
        ) : view === "followup" ? (
          <Followup q={q} />
        ) : view === "report" ? (
          <Reports q={q} />
        ) : view === "intake" ? (
          <Intake q={q} me={me} />
        ) : (
          <Portfolio q={q} me={me} />
        )}
      </main>
    </div>
  );
}
