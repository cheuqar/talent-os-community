"use client";
import { t as uiText, quantity } from "./i18n.js";
import { useState } from "react";
import {
  Field,
  Select,
  Form,
  Link,
  Note,
  useData,
  ErrorOrLoading,
  send,
  Metrics,
  time,
  stamp,
  txt,
  today,
} from "./common";
function Panel({ title, children }) {
  return (
    <details>
      <summary>{title}</summary>
      {children}
    </details>
  );
}
export default function Opening({ id, initialTab }) {
  const [version, refresh] = useState(0),
    r = useData("opening", { id }, version),
    cat = useData("management", {}, version),
    people = useData("people", {}, version);
  const [tab, setTab] = useState(
      ["pipeline", "work", "capacity", "history"].includes(initialTab)
        ? initialTab
        : "pipeline",
    ),
    [capacityMode, setMode] = useState(""),
    [move, setMove] = useState(null),
    [movePreview, setMovePreview] = useState(false);
  if (!r.data) return <ErrorOrLoading result={r} />;
  const o = r.data,
    s = o.state,
    edit = o.canWrite;
  const seats = Object.values(s.seats),
    cycles = Object.values(s.cycles),
    offers = Object.values(s.offers),
    placements = Object.values(s.placements),
    tasks = Object.values(s.tasks);
  const reload = () => refresh((n) => n + 1),
    run =
      (op, map = (x) => x) =>
      async (d, cmd) => {
        await send(op, id, map(d), cmd, o.version);
        reload();
      };
  const form = (op, children, map, label) => (
    <Form run={run(op, map)} submit={label || txt[op]} onConflict={reload}>
      {children}
    </Form>
  );
  const reason = <Field label={uiText("原因")} name="reason" required />,
    effective = (
      <Field
        label={uiText("生效時間（香港時間，留空為現在）")}
        type="datetime-local"
        name="effective"
      />
    );
  function dated(d) {
    return { ...d, effective: stamp(d.effective) };
  }
  const groups = (cat.data?.batches || []).filter(
    (b) => b.client === o.client?.id && b.status === "active",
  );
  const names = new Map(o.people.map((p) => [p.id, p.name]));
  const person = (c) => names.get(s.cycles[c]?.application) || uiText("候選人");
  const mode = capacityMode || o.mode;
  return (
    <>
      <div className="crumb">
        <Link view="portfolio">{uiText("客戶與職位")}</Link>
        {o.client && (
          <>
            {" "}
            /{" "}
            <Link view="client" params={{ id: o.client.id }}>
              {o.client.name}
            </Link>
          </>
        )}
        {o.batch && (
          <>
            {" "}
            /{" "}
            <Link view="batch" params={{ id: o.batch.id }}>
              {o.batch.name}
            </Link>
          </>
        )}
      </div>
      <h1>{o.title}</h1>
      <p className="sub">
        {o.ref || o.id} · {txt[o.status]} · {o.ownerName}
        {o.restricted ? uiText(" · 保密職位") : ""}
      </p>
      <div className="opening-links">
        <Link view="interviews" params={{ opening: id }}>
          {uiText("面試紀錄")}
        </Link>
        <Link
          view="assistant"
          params={{ opening: id, workflow: "client-intake" }}
        >
          {uiText("準備客戶接單會議")}
        </Link>
      </div>
      <div className="brief">
        <div>
          <span>{uiText("招聘目標")}</span>
          <strong>
            {o.mode === "fixed" ? quantity(o.target, "seat") : txt[o.mode]}
          </strong>
        </div>
        <div>
          <span>{uiText("已到職 / 待到職")}</span>
          <strong>
            {o.filled} / {o.reserved}
          </strong>
        </div>
        <div>
          <span>{uiText("下一步")}</span>
          <strong>
            {o.nextAction || uiText("尚未設定")} {o.deadline}
          </strong>
        </div>
      </div>
      <div className="tabs" aria-label={uiText("職位內容")}>
        {[
          ["pipeline", uiText("申請與聘書")],
          ["capacity", uiText("席位與批次")],
          ["work", uiText("安置與跟進")],
          ["history", uiText("變更紀錄")],
        ].map(([v, t]) => (
          <button
            key={v}
            className={v === tab ? "chosen" : ""}
            aria-pressed={v === tab}
            onClick={() => setTab(v)}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "pipeline" && (
        <>
          <h2>{uiText("申請名單")}</h2>
          {o.brief && <p>{o.brief}</p>}
          {edit && o.status === "active" && (
            <Panel title={uiText("新增候選人或重開申請")}>
              {form(
                "application",
                <>
                  <Field label={uiText("新候選人姓名")} name="name" />
                  <Field
                    label={uiText("為新候選人建立我管理的人才檔案")}
                    type="checkbox"
                    name="createProfile"
                    defaultChecked
                  />
                  <Select
                    label={uiText("或選擇已有候選人")}
                    name="person"
                    options={[
                      ["", uiText("建立新候選人")],
                      ...(people.data || []).map((p) => [
                        p.id,
                        p.name + " · " + p.id,
                      ]),
                    ]}
                  />
                </>,
                (d) =>
                  d.person
                    ? { person: d.person }
                    : { name: d.name, createProfile: d.createProfile === "on" },
                uiText("建立申請"),
              )}
            </Panel>
          )}
          {o.mode === "fixed" &&
            o.exposure >= o.available &&
            o.exposure > 0 && (
              <Note>
                {uiText("現有 ")}
                {o.exposure}
                {uiText(" 份待回覆聘書，可招聘席位為")}
                {o.available}
                {uiText("。發出更多聘書會增加超額風險。")}
              </Note>
            )}
          {!cycles.length && <p>{uiText("暫無申請。")}</p>}
          {cycles.map((c) => (
            <article key={c.id}>
              <h3>
                <Link
                  view="talents"
                  params={{
                    person: o.people.find((p) => p.id === c.application)
                      ?.person,
                  }}
                >
                  {person(c.id)}
                </Link>{" "}
                <small>
                  {uiText("第 ")}
                  {c.number}
                  {uiText(" 輪 ·")}
                  {c.active ? uiText("進行中") : uiText("已結束")}
                </small>
              </h3>
              {offers
                .filter((x) => x.cycle === c.id)
                .map((f) => (
                  <div className="record" key={f.id}>
                    <strong>
                      {uiText("聘書 v")}
                      {f.revision} ·{" "}
                      {
                        txt[
                          f.state === "issued" && f.expires < today()
                            ? "expired"
                            : f.state
                        ]
                      }
                    </strong>
                    <span>
                      {uiText("預計到職 ")}
                      {f.planned}
                      {uiText(" · 有效至")}
                      {f.expires}
                      {uiText(" · 批准人")} {f.approvedBy}
                    </span>
                    {f.terms && <p>{f.terms}</p>}
                    {edit && f.state === "issued" && (
                      <div className="inlineForms">
                        {o.status === "active" &&
                          f.expires >= today() &&
                          form(
                            "accept",
                            o.mode !== "fixed" &&
                              o.replacementVacancies.length > 0 ? (
                              <Select
                                label={uiText("替補空缺（選填）")}
                                name="vacancy"
                                options={[
                                  ["", uiText("新增安置")],
                                  ...o.replacementVacancies.map((id) => {
                                    const prior =
                                      s.placements[s.seats[id].lastPlacement];
                                    return [
                                      id,
                                      person(prior.cycle) +
                                        " · " +
                                        txt[prior.state] +
                                        " · " +
                                        prior.ended,
                                    ];
                                  }),
                                ]}
                              />
                            ) : o.mode === "fixed" && o.available > 1 ? (
                              <Select
                                label={uiText("預留席位")}
                                name="seat"
                                options={seats
                                  .filter((x) => x.state === "available")
                                  .map((x) => [
                                    x.id,
                                    uiText("席位 ") + (seats.indexOf(x) + 1),
                                  ])}
                              />
                            ) : null,
                            (d) => ({ offer: f.id, ...d }),
                            uiText("確認已接受並預留席位"),
                          )}
                        {form(
                          "withdraw",
                          null,
                          () => ({ offer: f.id }),
                          uiText("撤回聘書"),
                        )}
                      </div>
                    )}
                  </div>
                ))}
              {edit &&
                c.active &&
                o.status === "active" &&
                !placements.some((x) => x.cycle === c.id) && (
                  <Panel title={uiText("批准及發出聘書版本")}>
                    {form(
                      "issue",
                      <>
                        <Field
                          label={uiText("預計到職日期")}
                          type="date"
                          name="planned"
                          required
                        />
                        <Field
                          label={uiText("聘書到期日")}
                          type="date"
                          name="expires"
                          min={today()}
                          required
                        />
                        <Field
                          label={uiText("核准條款摘要")}
                          name="terms"
                          required
                        />
                      </>,
                      (d) => ({ ...d, cycle: c.id }),
                      uiText("批准及發出"),
                    )}
                  </Panel>
                )}
            </article>
          ))}
        </>
      )}
      {tab === "capacity" && (
        <>
          <h2>{uiText("席位明細")}</h2>
          <p className="caption">
            {o.mode === "fixed"
              ? uiText("可招聘 ") + o.available + uiText(" · 暫緩 ") + o.held
              : txt[o.mode]}
          </p>
          <ul className="rows">
            {seats.map((x) => (
              <li key={x.id}>
                <span>
                  {x.id}
                  <small>
                    {txt[x.state]}
                    {x.lastPlacement ? " · " + x.lastPlacement : ""}
                  </small>
                </span>
                {edit && ["available", "held"].includes(x.state) && (
                  <Panel title={uiText("處理席位")}>
                    {form(
                      "seat",
                      <>
                        <Select
                          label={uiText("席位操作")}
                          name="action"
                          options={[
                            [
                              x.state === "held" ? "release" : "hold",
                              x.state === "held"
                                ? uiText("釋放並重開招聘")
                                : uiText("暫緩"),
                            ],
                            ["retire", uiText("撤銷席位")],
                          ]}
                        />
                        {effective}
                        {reason}
                      </>,
                      (d) => ({ ...dated(d), seat: x.id }),
                    )}
                  </Panel>
                )}
              </li>
            ))}
          </ul>
          {edit && (
            <>
              <Panel title={uiText("修訂職位要求及下一步")}>
                {form(
                  "revise",
                  <>
                    <Field
                      name="brief"
                      label={uiText("職位要求")}
                      defaultValue={o.originalText?.brief ?? o.brief}
                    />
                    <Field
                      name="nextAction"
                      label={uiText("下一步")}
                      defaultValue={o.originalText?.nextAction ?? o.nextAction}
                      required
                    />
                    <Field
                      name="deadline"
                      label={uiText("限期")}
                      type="date"
                      defaultValue={o.deadline || ""}
                    />
                    {reason}
                  </>,
                  (d) => d,
                  uiText("儲存修訂"),
                )}
              </Panel>
              <Panel title={uiText("調整招聘目標")}>
                {form(
                  "capacity",
                  <>
                    <Select
                      label={uiText("新目標類別")}
                      name="mode"
                      value={mode}
                      onChange={(e) => setMode(e.target.value)}
                      options={["fixed", "unknown", "rolling"].map((x) => [
                        x,
                        txt[x],
                      ])}
                    />
                    {mode === "fixed" && (
                      <Field
                        label={uiText("調整後席位總數")}
                        name="target"
                        type="number"
                        min="0"
                        defaultValue={o.target ?? o.filled + o.reserved}
                        required
                      />
                    )}
                    {seats
                      .filter((x) => ["held", "available"].includes(x.state))
                      .map((x) => (
                        <Field
                          key={x.id}
                          type="checkbox"
                          label={uiText("撤銷 ") + x.id + " · " + txt[x.state]}
                          name={"retire_" + x.id}
                        />
                      ))}
                    {effective}
                    {reason}
                  </>,
                  (d) => ({
                    mode: d.mode,
                    target: d.mode === "fixed" ? Number(d.target) : null,
                    retire: seats
                      .filter((x) => d["retire_" + x.id])
                      .map((x) => x.id),
                    reason: d.reason,
                    effective: stamp(d.effective),
                  }),
                )}
              </Panel>
              {o.client && (
                <Panel title={uiText("調動招聘批次")}>
                  <Select
                    label={uiText("新的分類")}
                    value={move ?? o.batch?.id ?? ""}
                    onChange={(e) => {
                      setMove(e.target.value);
                      setMovePreview(false);
                    }}
                    options={[
                      ["", uiText("獨立職位")],
                      ...groups.map((b) => [b.id, b.name]),
                    ]}
                  />
                  <button
                    className="light"
                    onClick={() => setMovePreview(true)}
                    disabled={move === null || move === (o.batch?.id || "")}
                  >
                    {uiText("預覽調動")}
                  </button>
                  {movePreview && (
                    <>
                      <p>
                        {o.title}：{o.batch?.name || uiText("獨立職位")} →{" "}
                        {groups.find((b) => b.id === move)?.name ||
                          uiText("獨立職位")}
                        {uiText("。負責人及申請記錄沿用。")}
                      </p>
                      {form(
                        "membership",
                        <>
                          {effective}
                          {reason}
                        </>,
                        (d) => ({ ...dated(d), batch: move || null }),
                        uiText("確認調動"),
                      )}
                    </>
                  )}
                </Panel>
              )}
              <Panel title={uiText("交接負責人")}>
                <p>
                  {
                    placements.filter((x) =>
                      ["pending", "filled"].includes(x.state),
                    ).length
                  }{" "}
                  {uiText("個安置及 ")}
                  {tasks.filter((x) => !x.done).length}{" "}
                  {uiText("項待辦跟進會一併交接。")}
                </p>
                {form(
                  "owner",
                  <>
                    <Select
                      label={uiText("新負責人")}
                      name="owner"
                      options={o.owners.map((u) => [u.id, u.name])}
                    />
                    {reason}
                  </>,
                  (d) => d,
                  uiText("確認交接"),
                )}
              </Panel>
              {o.status !== "archived" && (
                <Panel title={uiText("變更招聘狀態")}>
                  {form(
                    "status",
                    <>
                      <Select
                        label={uiText("新狀態")}
                        name="status"
                        options={(
                          {
                            active: ["paused", "closed"],
                            paused: ["active", "closed"],
                            closed: ["active", "archived"],
                          }[o.status] || []
                        ).map((x) => [x, txt[x]])}
                      />
                      {o.status === "closed" && (
                        <Select
                          label={uiText("重開的空缺")}
                          name="vacancy"
                          options={[
                            ["", uiText("選擇空缺")],
                            ...seats
                              .filter((x) =>
                                o.mode === "fixed"
                                  ? x.state === "available"
                                  : o.replacementVacancies.includes(x.id),
                              )
                              .map((x) => [x.id, x.id]),
                          ]}
                        />
                      )}
                      <Field
                        type="checkbox"
                        label={uiText("已核對並保留所有未完成跟進的負責人")}
                        name="keepTasks"
                      />
                      {reason}
                    </>,
                    (d) => ({ ...d, keepTasks: d.keepTasks === "on" }),
                    uiText("確認變更"),
                  )}
                </Panel>
              )}
            </>
          )}
        </>
      )}
      {tab === "work" && (
        <>
          <h2>{uiText("安置與跟進")}</h2>
          {!placements.length && (
            <p>{uiText("接受聘書後即可安排到職及跟進。")}</p>
          )}
          {placements.map((p) => (
            <article key={p.id}>
              <h3>
                {person(p.cycle)} <small>{txt[p.state]}</small>
              </h3>
              <p>
                {uiText("預計到職 ")}
                {p.planned}
                {p.actual ? uiText(" · 實際到職 ") + p.actual : ""} · {p.owner}
              </p>
              <small>
                {p.id} · {p.seat}
                {p.previous ? uiText(" · 替補 ") + p.previous : ""}
              </small>
              {edit && p.state === "pending" && (
                <Panel title={uiText("處理待到職安置")}>
                  {form("confirm", effective, (d) => ({
                    ...dated(d),
                    placement: p.id,
                  }))}
                  {form(
                    "delay",
                    <Field
                      label={uiText("新預計到職日期")}
                      type="date"
                      name="date"
                      min={p.planned}
                      required
                    />,
                    (d) => ({ ...d, placement: p.id }),
                  )}
                  {form("fail", reason, (d) => ({ ...d, placement: p.id }))}
                </Panel>
              )}
              {edit && p.state === "filled" && (
                <Panel title={uiText("記錄離職")}>
                  {form(
                    "depart",
                    <>
                      {effective}
                      {reason}
                    </>,
                    (d) => ({ ...dated(d), placement: p.id }),
                  )}
                </Panel>
              )}
              <ul className="rows">
                {tasks
                  .filter((t) => t.placement === p.id)
                  .map((t) => (
                    <li key={t.id}>
                      <span>
                        {txt[t.party]}
                        {uiText("跟進 ·")}
                        {t.done ? uiText("已完成") : t.due}
                        <small>{t.owner}</small>
                      </span>
                      {edit && !t.done && (
                        <Panel title={uiText("處理跟進")}>
                          {form(
                            "task",
                            <Field
                              label={uiText("改為指定日期（留空即完成）")}
                              type="date"
                              name="date"
                            />,
                            (d) => ({ ...d, task: t.id }),
                          )}
                        </Panel>
                      )}
                    </li>
                  ))}
              </ul>
            </article>
          ))}
        </>
      )}
      {tab === "history" && (
        <>
          <h2>{uiText("變更紀錄")}</h2>
          <p className="caption">
            {uiText("職位 ID ·")}
            {id}
          </p>
          <ol className="ledger">
            {o.events.toReversed().map((e) => (
              <li key={e.id}>
                <strong>
                  {txt[e.kind]}
                  {e.corrects ? uiText(" · 更正") : ""}
                </strong>
                <span>
                  {e.actor}
                  {uiText(" · 生效")}
                  {time(e.effective)}
                  {uiText(" · 記錄")}
                  {time(e.recorded)}
                </span>
                {e.reason && <p>{e.reason}</p>}
                <small>
                  {e.id}
                  {e.corrects ? " ← " + e.corrects : ""}
                </small>
                {edit &&
                  ["seat", "confirm", "depart"].includes(e.kind) &&
                  !o.events.some((x) => x.corrects === e.id) && (
                    <Panel title={uiText("更正生效時間")}>
                      {form(
                        "correct",
                        <>
                          <Field
                            label={uiText("正確生效時間（香港時間）")}
                            type="datetime-local"
                            name="effective"
                            required
                          />
                          {reason}
                        </>,
                        (d) => ({ ...dated(d), event: e.id }),
                        uiText("提交更正"),
                      )}
                    </Panel>
                  )}
              </li>
            ))}
          </ol>
        </>
      )}
    </>
  );
}
