"use client";
import { t as uiText, language } from "./i18n.js";
import { useState, useEffect } from "react";
import { Link, Icon, Field, Form, Note, api } from "./common";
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
import LanguagePicker from "./language";
import Today from "./today";
import Talents from "./talents";
import Interviews from "./interviews";
import Assistant from "./assistant";
const nav = [
  ["today", uiText("今日工作台")],
  ["portfolio", uiText("客戶與職位")],
  ["talents", uiText("人才名冊")],
  ["interviews", uiText("面試紀錄")],
  ["work", uiText("待辦跟進")],
  ["assistant", uiText("招聘助理")],
  ["report", uiText("招聘報表")],
  ["documents", uiText("客戶及職位文件")],
  ["manage", uiText("客戶管理")],
];
function OrganizationPicker({ profiles, active }) {
  if (!profiles.length) return null;
  return (
    <label className="org-picker">
      {uiText("所屬機構")}
      <select
        aria-label={uiText("所屬機構")}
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
function Brand() {
  return (
    <>
      <img src="/brand/talent-os.png" width="42" height="42" alt="" />
      <span>Talent OS</span>
    </>
  );
}
function Login({ onLogin, picker }) {
  return (
    <main className="sign">
      <div className="brand">
        <Brand />
      </div>
      <h1>{uiText("登入招聘工作區")}</h1>
      <LanguagePicker />
      {picker}
      <Form
        submit={uiText("登入")}
        run={async (d) => {
          await api("", {}, { action: "login", ...d });
          onLogin();
        }}
      >
        <Field
          label={uiText("帳戶")}
          name="user"
          autoComplete="username"
          required
          autoFocus
        />
        <Field
          label={uiText("密碼")}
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
  if (me === undefined)
    return (
      <p className="loading" aria-busy="true">
        Talent OS…
      </p>
    );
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
      <a className="skip-link" href="#main-content">
        {uiText("跳至主要內容")}
      </a>
      <aside className="sidebar">
        <a className="brand" href={active ? "/org/" + active : "/"}>
          <Brand />
        </a>
        <span className="edition">Community Edition</span>
        {picker}
        <nav aria-label={uiText("主要導覽")}>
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
        <LanguagePicker />
        <div className="identity">
          <strong>{me.name}</strong>
          <button
            className="plain"
            onClick={async () => {
              await api("", {}, { action: "logout" });
              window.history.replaceState(null, "", location.pathname);
              setQ({});
              setMe(null);
            }}
          >
            {uiText("登出")}
          </button>
        </div>
      </aside>
      <main id="main-content" className="desk" tabIndex={-1}>
        <header className="top">
          <span>
            {profiles.find((p) => p.id === active)?.name ||
              uiText("招聘工作區")}
          </span>
          <time>
            {new Intl.DateTimeFormat(language() === "en" ? "en-HK" : "zh-HK", {
              timeZone: "Asia/Hong_Kong",
              month: "long",
              day: "numeric",
              weekday: "long",
            }).format(new Date())}{" "}
            {uiText("· 香港")}
          </time>
        </header>
        {view === "today" ? (
          <Today q={q} />
        ) : view === "interviews" ? (
          <Interviews q={q} />
        ) : view === "assistant" ? (
          <Assistant q={q} />
        ) : view === "documents" ? (
          <Documents />
        ) : view === "talents" ? (
          <Talents q={q} />
        ) : view === "opening" ? (
          <Opening id={q.id} initialTab={q.tab} />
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
