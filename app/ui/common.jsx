"use client";
import { useEffect, useState, useRef } from "react";
export const txt = {
  revise: "修訂職位要求",
  fixed: "固定席位",
  unknown: "人數待定",
  rolling: "持續招聘",
  active: "招聘中",
  paused: "暫停",
  closed: "已結束",
  archived: "已封存",
  completed: "已完成",
  available: "可招聘",
  held: "暫緩",
  filled: "已到職",
  reserved: "待到職",
  retired: "已撤銷",
  pending: "待到職",
  failed: "未有到職",
  departed: "已離職",
  issued: "待回覆",
  withdrawn: "已撤回",
  superseded: "已修訂",
  accepted: "已接受",
  candidate: "候選人",
  client: "客戶",
  created: "建立職位",
  membership: "調動批次",
  capacity: "調整目標",
  seat: "調整席位",
  application: "開立申請",
  issue: "批准及發出聘書",
  withdraw: "撤回聘書",
  accept: "接受聘書",
  delay: "延後到職",
  confirm: "確認到職",
  fail: "記錄未到職",
  depart: "記錄離職",
  owner: "交接職位",
  status: "更改招聘狀態",
  task: "更新跟進",
};
export const url = (view, params = {}) =>
  "?" +
  new URLSearchParams(
    Object.entries({ view, ...params }).filter(
      ([, v]) => v != null && v !== "",
    ),
  );
export function Link({ view, params, children, ...props }) {
  return (
    <a href={url(view, params)} {...props}>
      {children}
    </a>
  );
}
export const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Hong_Kong" }).format(
    new Date(),
  );
export const time = (v) =>
  new Intl.DateTimeFormat("zh-HK", {
    timeZone: "Asia/Hong_Kong",
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(v));
export const stamp = (v) =>
  v ? new Date(v + ":00+08:00").toISOString() : undefined;
export async function api(view, params = {}, body) {
  const org = location.pathname.match(/^\/org\/([A-Za-z0-9_-]+)\/?$/)?.[1];
  const headers = org ? { "x-talent-organization": org } : {};
  const response = await fetch(
    "/api/workspace" + url(view, params),
    body
      ? {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify(body),
          cache: "no-store",
        }
      : { headers, cache: "no-store" },
  );
  const data = await response.json();
  if (!response.ok) {
    const e = new Error(data.error);
    e.status = response.status;
    throw e;
  }
  return data;
}
export function useData(view, params = {}, revision = 0) {
  const key = JSON.stringify(params);
  const [result, set] = useState({});
  useEffect(() => {
    let live = true;
    const k = view + key;
    if (view)
      api(view, JSON.parse(key))
        .then((data) => live && set({ data, key: k }))
        .catch((e) => live && set({ error: e.message, key: k }));
    return () => {
      live = false;
    };
  }, [view, key, revision]);
  return result.key === view + key ? result : {};
}
export function Field({ label, children, ...props }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children || <input {...props} />}
    </label>
  );
}
export function Select({ label, name, options, ...props }) {
  return (
    <Field label={label}>
      <select aria-label={label} name={name} {...props}>
        {options.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </Field>
  );
}
export function Note({ children, error = false }) {
  return children ? (
    <p role={error ? "alert" : "status"} className={error ? "error" : "note"}>
      {children}
    </p>
  ) : null;
}
export function Form({
  run,
  children,
  submit = "儲存",
  onConflict,
  secondary,
  success = "已儲存。",
}) {
  const [busy, setBusy] = useState(false),
    [msg, setMsg] = useState(""),
    [err, setErr] = useState(false);
  const request = useRef({});
  async function send(e) {
    e.preventDefault();
    if (busy) return;
    const data = Object.fromEntries(new FormData(e.currentTarget)),
      key = JSON.stringify(data);
    if (request.current.key !== key)
      request.current = { key, id: crypto.randomUUID() };
    setBusy(true);
    setMsg("");
    try {
      await run(data, request.current.id);
      setErr(false);
      setMsg(success);
      request.current = {};
    } catch (e) {
      setErr(true);
      setMsg(e.message);
      if (e.status === 409) {
        onConflict?.();
        request.current = {};
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={send} className="form">
      <div className="fields">{children}</div>
      <div className="actions">
        <button disabled={busy}>{busy ? "處理中…" : submit}</button>
        {secondary}
      </div>
      <Note error={err}>{msg}</Note>
    </form>
  );
}
export const send = (op, target, payload, id, version) =>
  api("", {}, { action: "command", op, target, payload, id, version });
export function Metrics({ r }) {
  if (!r) return null;
  return (
    <section className="metrics" aria-label="可見職位席位統計">
      {[
        ["固定席位", r.target],
        ["已到職", r.filled],
        ["待到職", r.reserved],
        ["可招聘", r.available],
        ["暫緩", r.held],
      ].map(([label, n]) => (
        <div key={label}>
          <span>{label}</span>
          <strong>{n}</strong>
        </div>
      ))}
      {r.unknown + r.rolling > 0 && (
        <p>
          {["unknown", "rolling"].map((m) => (
            <span key={m} className="modeLine">
              {txt[m]} {r[m]} 個職位 · 已到職 {r.byMode[m].filled} 人 · 待到職{" "}
              {r.byMode[m].reserved} 人
            </span>
          ))}
        </p>
      )}
    </section>
  );
}
export function OpeningTable({ rows }) {
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            {[
              "職位／參考編號",
              "負責人",
              "目標",
              "已到職",
              "待到職",
              "可招聘",
              "下一步",
            ].map((x) => (
              <th key={x}>{x}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.id}>
              <td>
                <Link view="opening" params={{ id: x.id }}>
                  {x.title}
                </Link>
                <small>
                  {x.ref || x.id} · {txt[x.status]}
                </small>
              </td>
              <td>{x.ownerName}</td>
              <td>{x.target ?? txt[x.mode]}</td>
              <td>{x.filled}</td>
              <td>{x.reserved}</td>
              <td>{x.mode === "fixed" ? x.available : "—"}</td>
              <td>
                {x.nextAction || "—"}
                <small>{x.deadline}</small>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function ErrorOrLoading({ result }) {
  return <Note error={!!result.error}>{result.error || "載入中…"}</Note>;
}
export function Icon({ name }) {
  const paths = {
    talents: "M15 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M5 20v-2a7 7 0 0 1 14 0v2z",
    portfolio: "M3 7h7l2 2h9v11H3z M3 7V5h7l2 2h8v2",
    work: "M4 6h16v14H4z M8 3v6 M16 3v6 M4 11h16",
    report: "M4 20V5 M4 20h17 M8 17v-5 M13 17V7 M18 17v-8",
    manage: "M3 7h18 M3 17h18 M8 4v6 M16 14v6",
  };
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
