"use client";
import { t as uiText, quantity } from "./i18n.js";
import { useState } from "react";
import Handover from "./handover";
import {
  api,
  send,
  useData,
  Link,
  url,
  Field,
  Select,
  Form,
  Note,
  Metrics,
  OpeningTable,
  ErrorOrLoading,
  txt,
  today,
  time,
} from "./common";
const to = (v, p) => location.assign(url(v, p));
function Filter({ q }) {
  return (
    <form className="filters">
      {["view", "id"].map((k) => (
        <input
          type="hidden"
          key={k}
          name={k}
          value={q[k] || (k === "view" ? "portfolio" : "")}
        />
      ))}
      <Field
        label={uiText("搜尋客戶或職位")}
        name="q"
        defaultValue={q.q}
        placeholder={uiText("職位、客戶或參考編號")}
      />
      <Select
        label={uiText("顯示範圍")}
        name="archive"
        defaultValue={q.archive || ""}
        options={[
          ["", uiText("目前職位")],
          ["only", uiText("已封存")],
          ["all", uiText("包括已封存")],
        ]}
      />
      <button className="light">{uiText("搜尋")}</button>
    </form>
  );
}
export function Portfolio({ q, me }) {
  const client = q.view === "client" ? q.id : "",
    batch = q.view === "batch" ? q.id : "";
  const dir = useData("directory", { q: q.q || "", page: q.clientPage || 1 }),
    parent = useData(client ? "client" : batch ? "batch" : "", { id: q.id });
  const [listVersion, reloadList] = useState(0);
  const list = useData(
    "list",
    {
      client,
      batch,
      q: q.q || "",
      archive: q.archive || "",
      page: q.page || 1,
    },
    listVersion,
  );
  const [preview, setPreview] = useState(null),
    [problem, setProblem] = useState("");
  const meta = parent.data,
    r = list.data;
  const groups = Object.groupBy(r?.rows || [], (x) =>
    [x.client?.id || "", x.batch?.id || ""].join("/"),
  );
  return (
    <>
      <div className="crumb">
        <Link view="portfolio">{uiText("客戶與職位")}</Link>
        {meta?.parent && (
          <>
            {" "}
            /{" "}
            <Link view="client" params={{ id: meta.parent.id }}>
              {meta.parent.name}
            </Link>
          </>
        )}
        {(client || batch) && <> / {meta?.name}</>}
      </div>
      <div className="title">
        <h1>
          {meta?.name ||
            (client
              ? uiText("客戶")
              : batch
                ? uiText("招聘批次")
                : uiText("客戶與職位"))}
        </h1>
        {!client && !batch && me.admin === 1 && (
          <Link className="button" view="manage">
            {uiText("新增客戶")}
          </Link>
        )}
        {client && meta?.canWrite && (
          <Link className="button" view="intake" params={{ client }}>
            {uiText("新增職位")}
          </Link>
        )}
        {batch && meta?.canWrite && meta?.client && (
          <Link
            className="button"
            view="intake"
            params={{ client: meta.client, batch }}
          >
            {uiText("新增職位")}
          </Link>
        )}
      </div>
      {parent.error && <Note error>{parent.error}</Note>}
      {meta?.brief && <p>{meta.brief}</p>}
      {meta?.coordinator && (
        <p>
          {uiText("客戶聯絡人 ·")}
          {meta.coordinator}
        </p>
      )}
      {meta?.deadline && (
        <p>
          {uiText("目標日期 ·")}
          {meta.deadline}
        </p>
      )}
      {batch && meta?.canWrite && meta.client && meta.status === "active" && (
        <Attach batch={batch} client={meta.client} name={meta.name} />
      )}
      {!client && !batch && <Filter q={q} />}
      {!client && !batch && dir.data && (
        <section>
          <h2>{uiText("客戶組合")}</h2>
          <div className="clientlist">
            {dir.data.clients.map((c) => (
              <Link key={c.id} view="client" params={{ id: c.id }}>
                <span className="monogram">
                  {(c.ref || c.name).slice(0, 2)}
                </span>
                <span>
                  <strong>{c.name}</strong>
                  <small>
                    {c.ref} · {quantity(c.batchCount, "batch")} ·{" "}
                    {quantity(c.totals.openings, "opening")}
                  </small>
                </span>
                <b>{uiText("查看客戶")}</b>
              </Link>
            ))}
            {!dir.data.clients.length && (
              <p>{uiText("暫無可見客戶。已獲授權的職位會列於下方。")}</p>
            )}
          </div>
          <div className="actions">
            {dir.data.page > 1 && (
              <Link
                view="portfolio"
                params={{ ...q, clientPage: dir.data.page - 1 }}
              >
                {uiText("上一頁客戶")}
              </Link>
            )}
            {dir.data.page * dir.data.size < dir.data.total && (
              <Link
                view="portfolio"
                params={{ ...q, clientPage: dir.data.page + 1 }}
              >
                {uiText("下一頁客戶")}
              </Link>
            )}
          </div>
        </section>
      )}
      {meta?.canWrite && client && (
        <details>
          <summary>{uiText("新增招聘批次")}</summary>
          <Form
            submit={uiText("建立批次")}
            run={async (d, id) =>
              to("batch", { id: (await send("batch", client, d, id)).id })
            }
          >
            <Field label={uiText("批次名稱")} name="name" required />
            <Field label={uiText("客戶參考編號")} name="ref" />
            <Field label={uiText("共同招聘要求")} name="brief" />
            <Field label={uiText("客戶聯絡人")} name="coordinator" />
            <Field label={uiText("目標日期")} name="deadline" type="date" />
          </Form>
        </details>
      )}
      <section>
        <h2>{uiText("可見職位的席位分佈")}</h2>
        <Metrics r={r?.totals} />
      </section>
      {(client || batch) && <Filter q={q} />}
      {!r ? (
        <ErrorOrLoading result={list} />
      ) : (
        <>
          <p className="caption">
            {quantity(r.total, "opening")} · {quantity(r.groups, "group")}
          </p>
          {Object.entries(groups).map(([key, rows]) => (
            <section key={key}>
              <h2>
                {!client && !batch && rows[0].client && (
                  <small>{rows[0].client.name}</small>
                )}
                {rows[0].batch ? (
                  <Link view="batch" params={{ id: rows[0].batch.id }}>
                    {rows[0].batch.name}
                  </Link>
                ) : (
                  uiText("獨立職位")
                )}
              </h2>
              <OpeningTable rows={rows} />
            </section>
          ))}
          {r.rows.some((x) => x.canWrite) && (
            <Handover
              onChange={() => reloadList((n) => n + 1)}
              rows={r.rows.filter((x) => x.canWrite)}
            />
          )}{" "}
          {!r.total && <p>{uiText("此範圍內沒有相符的職位。")}</p>}
          <div className="actions">
            {r.page > 1 && (
              <Link
                view={q.view || "portfolio"}
                params={{ ...q, page: r.page - 1 }}
              >
                {uiText("上一頁")}
              </Link>
            )}
            {r.page * r.size < r.total && (
              <Link
                view={q.view || "portfolio"}
                params={{ ...q, page: r.page + 1 }}
              >
                {uiText("下一頁")}
              </Link>
            )}
          </div>
        </>
      )}
      {(batch || client) && meta?.canWrite && (
        <details>
          <summary>{batch ? uiText("批次操作") : uiText("客戶操作")}</summary>
          <button
            className="light"
            onClick={async () => {
              try {
                setPreview(
                  await api("container", {
                    id: batch || client,
                    kind: batch ? "batch" : "client",
                  }),
                );
                setProblem("");
              } catch (e) {
                setProblem(e.message);
                setPreview(null);
              }
            }}
          >
            {uiText("預覽受影響職位")}
          </button>
          <Note error>{problem}</Note>
          {preview && (
            <>
              <ul>
                {preview.map((x) => (
                  <li key={x.id}>
                    {x.title} · {txt[x.status]}
                  </li>
                ))}
              </ul>
              <Form
                submit={uiText("確認執行")}
                run={async (d, id) => {
                  await send(
                    batch ? "container" : "clientContainer",
                    batch || client,
                    {
                      ...d,
                      version: meta.version,
                      members: preview.map((x) => [x.id, x.version]).sort(),
                      keepTasks: d.keepTasks === "on",
                    },
                    id,
                  );
                  location.reload();
                }}
              >
                <Select
                  label={uiText("操作")}
                  name="action"
                  options={[
                    ["pause", uiText("暫停組內招聘")],
                    ["complete", uiText("完成招聘")],
                    ["archive", uiText("封存記錄")],
                  ]}
                />
                <Field label={uiText("原因")} name="reason" required />
                <Field
                  label={uiText("保留尚待完成的跟進及負責人")}
                  type="checkbox"
                  name="keepTasks"
                />
              </Form>
            </>
          )}
        </details>
      )}
    </>
  );
}
function Attach({ batch, client, name }) {
  const choices = useData("options", { client }),
    [selected, setSelected] = useState(""),
    [preview, setPreview] = useState(false);
  const items = (choices.data?.openings || []).filter(
    (o) => o.canWrite && o.batch?.id !== batch,
  );
  const item = items.find((x) => x.id === selected);
  return (
    <details>
      <summary>{uiText("加入已有職位")}</summary>
      <Select
        label={uiText("選擇職位")}
        value={selected}
        onChange={(e) => {
          setSelected(e.target.value);
          setPreview(false);
        }}
        options={[
          ["", uiText("請選擇")],
          ...items.map((o) => [
            o.id,
            o.title + " · " + (o.ref || uiText("無客戶編號")),
          ]),
        ]}
      />
      <button
        className="light"
        disabled={!item}
        onClick={() => setPreview(true)}
      >
        {uiText("預覽調動")}
      </button>
      {item && preview && (
        <>
          <p>
            {item.title} · {item.batch?.name || uiText("獨立職位")} → {name}
          </p>
          <Form
            submit={uiText("確認加入批次")}
            run={async (d, id) => {
              await send(
                "membership",
                item.id,
                { batch, ...d },
                id,
                item.version,
              );
              location.reload();
            }}
          >
            <Field label={uiText("原因")} name="reason" required />
          </Form>
        </>
      )}
    </details>
  );
}
function recordLabels(records) {
  const unique = new Map(records.map((r) => [r.id, r]));
  const names = new Map();
  for (const r of unique.values())
    names.set(r.name, (names.get(r.name) || 0) + 1);
  const labels = new Map();
  for (const r of unique.values()) {
    const parts = [r.name];
    if (r.ref) parts.push(r.ref);
    if (!r.ref || names.get(r.name) > 1) {
      let size = 6;
      while (
        size < r.id.length &&
        [...unique.keys()].some(
          (id) => id !== r.id && id.slice(-size) === r.id.slice(-size),
        )
      )
        size++;
      parts.push("#" + r.id.slice(-size));
    }
    labels.set(r.id, parts.join(" · "));
  }
  return labels;
}
function containerLabels(clients, batches) {
  const accounts = recordLabels([
    ...clients,
    ...batches.flatMap((b) => (b.parent ? [b.parent] : [])),
  ]);
  const jobs = recordLabels(batches);
  for (const b of batches)
    if (b.parent)
      jobs.set(b.id, accounts.get(b.parent.id) + " / " + jobs.get(b.id));
  return { accounts, jobs };
}
export function Management({ me }) {
  const r = useData("management");
  const [query, setQuery] = useState(""),
    [page, setPage] = useState(0);
  const matches = (x) =>
    [x.name, x.ref].some((v) => v.toLowerCase().includes(query.toLowerCase()));
  const clients = (r.data?.clients || []).filter(matches),
    batches = (r.data?.batches || []).filter(matches);
  const labels = containerLabels(r.data?.clients || [], r.data?.batches || []);
  const size = 10;
  return (
    <>
      <h1>{uiText("客戶管理")}</h1>
      {!!me.admin && (
        <details open={!r.data?.clients.length}>
          <summary>{uiText("新增客戶")}</summary>
          <Form
            submit={uiText("建立客戶")}
            run={async (d, id) =>
              to("client", {
                id: (await send("client", "workspace", d, id)).id,
              })
            }
          >
            <Field name="name" label={uiText("客戶名稱")} required />
            <Field name="ref" label={uiText("客戶參考編號")} />
          </Form>
        </details>
      )}
      {!r.data ? (
        <ErrorOrLoading result={r} />
      ) : (
        <>
          <Field
            label={uiText("搜尋可管理的客戶或批次")}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
          />
          <h2>{uiText("可管理的客戶")}</h2>
          <ul className="rows">
            {clients.slice(page * size, (page + 1) * size).map((c) => (
              <li key={c.id}>
                <Link view="client" params={{ id: c.id }}>
                  {labels.accounts.get(c.id)}
                </Link>
              </li>
            ))}
          </ul>
          <h2>{uiText("可管理的批次")}</h2>
          <ul className="rows">
            {batches.slice(page * size, (page + 1) * size).map((b) => (
              <li key={b.id}>
                <Link view="batch" params={{ id: b.id }}>
                  {labels.jobs.get(b.id)}
                </Link>
                <span>
                  {b.status === "active" ? uiText("進行中") : txt[b.status]}
                </span>
              </li>
            ))}
          </ul>
          <div className="actions">
            {page > 0 && (
              <button className="light" onClick={() => setPage(page - 1)}>
                {uiText("上一頁")}
              </button>
            )}
            {(page + 1) * size < Math.max(clients.length, batches.length) && (
              <button className="light" onClick={() => setPage(page + 1)}>
                {uiText("下一頁")}
              </button>
            )}
          </div>
        </>
      )}
    </>
  );
}
const blankLine = (me, batch) => ({
  line: crypto.randomUUID(),
  title: "",
  ref: "",
  mode: "fixed",
  target: 1,
  owner: me.id,
  batch: batch || "",
  nextAction: "",
  deadline: "",
  selected: true,
});
export function Intake({ q, me }) {
  const choices = useData("options", { client: q.client }),
    cat = useData("management"),
    parent = useData("client", { id: q.client });
  const [request] = useState(() => crypto.randomUUID()),
    [lines, set] = useState(() => [blankLine(me, q.batch)]),
    [results, setResults] = useState(null),
    [preview, setPreview] = useState(false),
    [busy, setBusy] = useState(false),
    [error, err] = useState("");
  const batches = (cat.data?.batches || []).filter(
    (b) => b.client === q.client && b.status === "active",
  );
  function update(i, patch) {
    set(lines.map((x, j) => (j === i ? { ...x, ...patch } : x)));
    setPreview(false);
    setResults(null);
  }
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    err("");
    try {
      const r = await api(
        "",
        {},
        {
          action: preview ? "intake" : "preview",
          request,
          client: q.client,
          lines: lines
            .filter((x) => x.selected)
            .map(({ selected, ...x }) => ({
              ...x,
              target: x.mode === "fixed" ? Number(x.target) : null,
              grantCreator: !!x.restricted,
              batch: x.batch || null,
            })),
        },
      );
      setResults(r);
      setPreview(!preview);
    } catch (e) {
      err(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="crumb">
        <Link view="client" params={{ id: q.client }}>
          {parent.data?.name || uiText("客戶")}
        </Link>{" "}
        {uiText("/ 職位接單")}
      </div>
      <h1>{uiText("新增職位")}</h1>
      {parent.data && !parent.data.canWrite && (
        <p>{uiText("提交後，你可管理本次建立的職位。")}</p>
      )}
      <form onSubmit={submit}>
        {lines.map((x, i) => {
          const result = results?.find((r) => r.line === x.line),
            edit = (k, v) => update(i, { [k]: v });
          return (
            <fieldset key={x.line}>
              <legend>
                {uiText("職位")}
                {i + 1}
              </legend>
              <div className="fields">
                <Field
                  label={uiText("納入本次接單")}
                  type="checkbox"
                  checked={x.selected}
                  onChange={(e) => edit("selected", e.target.checked)}
                />
                <Field
                  label={uiText("職位名稱")}
                  value={x.title}
                  onChange={(e) => edit("title", e.target.value)}
                />
                <Field
                  label={uiText("客戶職位編號")}
                  value={x.ref}
                  onChange={(e) => edit("ref", e.target.value)}
                />
                <Select
                  label={uiText("招聘批次")}
                  value={x.batch}
                  onChange={(e) => edit("batch", e.target.value)}
                  options={[
                    ...(parent.data?.canWrite
                      ? [["", uiText("獨立職位")]]
                      : []),
                    ...batches.map((b) => [b.id, b.name]),
                  ]}
                />
                <Select
                  label={uiText("目標類別")}
                  value={x.mode}
                  onChange={(e) => edit("mode", e.target.value)}
                  options={["fixed", "unknown", "rolling"].map((m) => [
                    m,
                    txt[m],
                  ])}
                />
                {x.mode === "fixed" && (
                  <Field
                    label={uiText("授權席位")}
                    type="number"
                    min="1"
                    value={x.target}
                    onChange={(e) => edit("target", e.target.value)}
                  />
                )}
                <Select
                  label={uiText("負責人")}
                  value={x.owner}
                  onChange={(e) => edit("owner", e.target.value)}
                  options={(
                    cat.data?.clients.find((c) => c.id === q.client)
                      ?.owners || [me]
                  )
                    .filter((u) => !x.restricted || u.id === me.id)
                    .map((u) => [u.id, u.name])}
                />
                <Field
                  label={uiText("下一步")}
                  value={x.nextAction}
                  onChange={(e) => edit("nextAction", e.target.value)}
                />
                <Field
                  label={uiText("限期")}
                  type="date"
                  value={x.deadline}
                  onChange={(e) => edit("deadline", e.target.value)}
                />
                <Field
                  label={uiText("職位要求")}
                  value={x.brief || ""}
                  onChange={(e) => edit("brief", e.target.value)}
                />
                <Field
                  label={uiText("保密職位，只授權建立者管理")}
                  type="checkbox"
                  checked={!!x.restricted}
                  onChange={(e) => edit("restricted", e.target.checked)}
                />
              </div>
              {x.ref && (
                <details>
                  <summary>{uiText("處理相同客戶職位編號")}</summary>
                  <p>
                    {uiText("選擇相同客戶職位編號的記錄，或確認另建職位。")}
                  </p>
                  <Select
                    label={uiText("連結至已有職位")}
                    value={x.link || ""}
                    onChange={(e) => edit("link", e.target.value)}
                    options={[
                      ["", uiText("選擇職位")],
                      ...(choices.data?.openings || [])
                        .filter((o) => o.ref === x.ref)
                        .map((o) => [o.id, o.title + " · " + o.ref]),
                    ]}
                  />
                  <Field
                    label={uiText("確認另建職位")}
                    type="checkbox"
                    checked={!!x.createSeparate}
                    onChange={(e) => edit("createSeparate", e.target.checked)}
                  />
                </details>
              )}
              {result && (
                <Note error={!!result.message}>
                  {result.message ||
                    {
                      created: preview ? uiText("將會建立") : uiText("已建立"),
                      linked: preview ? uiText("將會連結") : uiText("已連結"),
                    }[result.outcome]}{" "}
                  {result.id && (
                    <Link view="opening" params={{ id: result.id }}>
                      {uiText("開啟職位")}
                    </Link>
                  )}
                </Note>
              )}
            </fieldset>
          );
        })}
        <div className="actions">
          <button
            type="button"
            className="light"
            onClick={() => {
              set([...lines, blankLine(me, q.batch)]);
              setPreview(false);
              setResults(null);
            }}
          >
            {uiText("加入另一職位")}
          </button>
          <button disabled={busy || !lines.some((x) => x.selected)}>
            {preview ? uiText("確認提交已選項目") : uiText("預覽接單")}
          </button>
        </div>
        <Note error>{error}</Note>
      </form>
    </>
  );
}
function taskContext(t) {
  return [
    t.client && [t.client.name, t.client.ref].filter(Boolean).join(" · "),
    t.batch && [t.batch.name, t.batch.ref].filter(Boolean).join(" · "),
    t.title,
    t.ref || "#" + t.opening.slice(-6),
  ]
    .filter(Boolean)
    .join(" / ");
}
export function Work({ me, q }) {
  const r = useData("work");
  const mine = q.mine === "1";
  const rows = r.data?.filter((t) => !mine || t.owner === me.id);
  return (
    <>
      <h1>{uiText("待辦跟進")}</h1>
      <Field
        type="checkbox"
        label={uiText("只顯示我負責的跟進")}
        checked={mine}
        onChange={(e) => to("work", e.target.checked ? { mine: "1" } : {})}
      />
      {!rows ? (
        <ErrorOrLoading result={r} />
      ) : (
        <ul className="rows">
          {rows.map((t) => (
            <li key={t.id}>
              <span>
                <Link
                  view="followup"
                  params={{ id: t.opening, task: t.id, mine: q.mine }}
                >
                  {t.candidate} · {txt[t.party]}
                  {uiText("跟進")}
                </Link>
                <small>{taskContext(t)}</small>
                <small>
                  {uiText("聯絡對象 · ")}
                  {t.contact}
                  {uiText("　負責人 ·")}
                  {t.ownerName}
                </small>
              </span>
              <time>{t.due}</time>
            </li>
          ))}
          {!rows.length && <li>{uiText("沒有待辦跟進。")}</li>}
        </ul>
      )}
    </>
  );
}
export function Followup({ q }) {
  const [revision, refresh] = useState(0),
    r = useData("followup", { id: q.id, task: q.task }, revision);
  if (!r.data) return <ErrorOrLoading result={r} />;
  const t = r.data,
    back = q.mine === "1" ? { mine: "1" } : {};
  const commit = async (d, id) => {
    await send("task", t.opening, { task: t.id, ...d }, id, t.version);
    to("work", back);
  };
  return (
    <>
      <div className="crumb">
        <Link view="work" params={back}>
          {uiText("返回待辦跟進")}
        </Link>
      </div>
      <h1>
        {t.candidate} · {txt[t.party]}
        {uiText("跟進")}
      </h1>
      <p>{taskContext(t)}</p>
      <p>
        {uiText("聯絡對象 · ")}
        {t.contact}
        {uiText("　負責人 ·")}
        {t.ownerName}
      </p>
      <p>
        {uiText("跟進日期 · ")}
        {t.due}
        {uiText("　申請第")}
        {t.cycle}
        {uiText(" 輪 ·")}
        {txt[t.placementStatus]}
      </p>
      {!t.done && (
        <p>
          <Link
            view="assistant"
            params={{
              opening: t.opening,
              workflow: "placement-check-in",
              task: t.id,
            }}
          >
            {uiText("準備這次跟進")}
          </Link>
        </p>
      )}
      {t.done ? (
        <Note>{uiText("已完成跟進。")}</Note>
      ) : (
        t.canWrite && (
          <>
            <Form
              submit={uiText("完成跟進並返回")}
              run={commit}
              onConflict={() => refresh((v) => v + 1)}
            />
            <Form
              submit={uiText("儲存新日期並返回")}
              run={commit}
              onConflict={() => refresh((v) => v + 1)}
            >
              <Field
                label={uiText("新跟進日期")}
                name="date"
                defaultValue={t.due}
                type="date"
                required
              />
            </Form>
          </>
        )
      )}
      <Link view="opening" params={{ id: t.opening }}>
        {uiText("查看職位")}
      </Link>
    </>
  );
}
export function Reports({ q }) {
  const day = today(),
    next = new Date(day + "T12:00:00Z");
  next.setUTCDate(next.getUTCDate() + 1);
  const params = {
    from: q.from || day.slice(0, 7) + "-01",
    until: q.until || next.toISOString().slice(0, 10),
    known: q.known ? new Date(q.known + ":00+08:00").toISOString() : "",
    client: q.client || "",
    batch: q.batch || "",
  };
  const [selectedClient, selectClient] = useState(q.client || ""),
    [selectedBatch, selectBatch] = useState(q.batch || "");
  const options = useData("options", {
      client: selectedClient,
      historical: "1",
    }),
    r = useData("report", params);
  const labels = containerLabels(
    options.data?.clients || [],
    options.data?.batches || [],
  );
  return (
    <>
      <h1>{uiText("招聘報表")}</h1>
      <form className="filters">
        <input type="hidden" name="view" value="report" />
        <Field
          label={uiText("開始日期（包括）")}
          type="date"
          name="from"
          defaultValue={params.from}
          required
        />
        <Field
          label={uiText("結束日期（不包括）")}
          type="date"
          name="until"
          defaultValue={params.until}
          required
        />
        <Field
          label={uiText("按當時已知資料（香港時間）")}
          name="known"
          type="datetime-local"
          defaultValue={q.known}
        />
        <Select
          label={uiText("客戶")}
          name="client"
          value={selectedClient}
          onChange={(e) => {
            selectClient(e.target.value);
            selectBatch("");
          }}
          options={[
            ["", uiText("所有可見客戶")],
            ...(options.data?.clients || []).map((c) => [
              c.id,
              labels.accounts.get(c.id),
            ]),
          ]}
        />
        <Select
          label={uiText("招聘批次")}
          name="batch"
          value={selectedBatch}
          onChange={(e) => selectBatch(e.target.value)}
          options={[
            ["", uiText("所有可見批次及獨立職位")],
            ...(options.data?.batches || []).map((b) => [
              b.id,
              labels.jobs.get(b.id),
            ]),
          ]}
        />
        <button>{uiText("檢視報表")}</button>
      </form>
      {!r.data ? (
        <ErrorOrLoading result={r} />
      ) : (
        <>
          <h2>{uiText("期末席位")}</h2>
          <Metrics r={r.data.totals} />
          <p className="caption">
            {uiText("香港時間 ")}
            {time(r.data.close)} · {r.data.rows.length}
            {uiText(" 個可見職位")}
            {r.data.totals.target > 0
              ? uiText(" · 固定席位到職率 ") +
                Math.round(
                  (r.data.totals.filled * 100) / r.data.totals.target,
                ) +
                "%"
              : ""}
          </p>
          <OpeningTable rows={r.data.rows} />
          <details>
            <summary>{uiText("核對期末席位及安置記錄")}</summary>
            {r.data.rows.map((row) => (
              <section key={row.id}>
                <h3>{row.title}</h3>
                <ul>
                  {row.seats.map((x) => (
                    <li key={x.id}>
                      {txt[x.state]} · {x.id}
                      {x.placement ? " · " + x.placement : ""}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </details>
          <h2>
            {uiText("期間實際到職 ·")} {r.data.starts.length}
          </h2>
          <ul className="rows">
            {r.data.starts.map((s) => (
              <li key={s.id}>
                <span>
                  <Link view="opening" params={{ id: s.opening }}>
                    {s.title}
                  </Link>
                  <small>
                    {s.id} · {txt[s.mode]} ·{" "}
                    {s.batch?.name || uiText("獨立職位")}
                  </small>
                </span>
                <time>{time(s.actual)}</time>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
