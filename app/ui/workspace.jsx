"use client";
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
import Opening from "./opening";
const nav = [
  ["portfolio", "客戶與職位"],
  ["work", "待辦跟進"],
  ["report", "招聘報表"],
  ["manage", "客戶管理"],
];
function Login({ onLogin }) {
  return (
    <main className="sign">
      <div className="brand">
        <i /> Talent OS
      </div>
      <h1>登入招聘工作區</h1>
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
export default function Workspace() {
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
  if (!me) return <Login onLogin={session} />;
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
        <a className="brand" href="/">
          <i />
          Talent OS
        </a>
        <span className="edition">Community Edition</span>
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
              location.replace("/");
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
        {view === "opening" ? (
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
