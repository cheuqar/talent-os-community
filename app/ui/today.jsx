"use client";
import { t as uiText, quantity, language } from "./i18n.js";
import { ErrorOrLoading, Link, useData, txt } from "./common";

const kinds = {
  followup: uiText("到職跟進"),
  offer: uiText("聘書回覆"),
  expired: uiText("逾期聘書 · 撤回或重發"),
  start: uiText("確認到職"),
  opening: uiText("職位行動"),
};
export default function Today({ q }) {
  const mine = q.mine === "1";
  const result = useData("today", {
    mine: mine ? "1" : "",
    kind: q.kind || "",
    when: q.when || "",
    page: q.page || 1,
  });
  const data = result.data;
  const params = { mine: q.mine, kind: q.kind, when: q.when };
  return (
    <>
      <div className="title">
        <h1>{uiText("今日工作台")}</h1>
        <div className="segments" aria-label={uiText("工作範圍")}>
          <Link
            view="today"
            params={{ ...params, mine: "" }}
            aria-current={!mine ? "true" : undefined}
          >
            {uiText("團隊工作")}
          </Link>
          <Link
            view="today"
            params={{ ...params, mine: "1" }}
            aria-current={mine ? "true" : undefined}
          >
            {uiText("我的工作")}
          </Link>
        </div>
      </div>
      {!data ? (
        <ErrorOrLoading result={result} />
      ) : (
        <>
          <section className="day-summary" aria-label={uiText("工作摘要")}>
            <div className="day-lead">
              <strong>{data.due}</strong>
              <span>{uiText("今天或已到期")}</span>
            </div>
            <div>
              <strong>{data.types.offer}</strong>
              <span>{uiText("待回覆聘書")}</span>
            </div>
            <div>
              <strong>{data.types.start}</strong>
              <span>{uiText("待確認到職")}</span>
            </div>
            <div>
              <strong>{data.openings}</strong>
              <span>{uiText("招聘中職位")}</span>
            </div>
          </section>
          <div className="schedule-title">
            <h2>{uiText("工作日程")}</h2>
            <span>{quantity(data.total, "item")}</span>
          </div>
          <form className="filters compact">
            <input type="hidden" name="view" value="today" />
            <input type="hidden" name="mine" value={mine ? "1" : ""} />
            <label className="field">
              {uiText("工作類別")}
              <select name="kind" defaultValue={q.kind || ""}>
                <option value="">{uiText("全部類別")}</option>
                {Object.entries(kinds).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              {uiText("日期")}
              <select name="when" defaultValue={q.when || ""}>
                <option value="">{uiText("全部日期")}</option>
                <option value="due">{uiText("今天或已到期")}</option>
                <option value="next">{uiText("即將到期")}</option>
              </select>
            </label>
            <button className="light">{uiText("篩選日程")}</button>
          </form>
          <ol className="schedule">
            {data.rows.map((i) => (
              <li key={i.key}>
                <time
                  dateTime={i.due}
                  className={i.due <= data.today ? "due" : ""}
                >
                  {new Intl.DateTimeFormat(
                    language() === "en" ? "en-GB" : "zh-HK",
                    {
                      month: "short",
                      day: "numeric",
                      timeZone: "Asia/Hong_Kong",
                    },
                  ).format(new Date(i.due + "T12:00:00+08:00"))}
                  <small>
                    {i.due === data.today
                      ? uiText("今天")
                      : i.due < data.today
                        ? uiText("已到期")
                        : uiText("即將到期")}
                  </small>
                </time>
                <div>
                  <span className="schedule-kind">
                    {i.kind === "followup"
                      ? txt[i.party] +
                        uiText("跟進") +
                        (["failed", "departed"].includes(i.placementStatus)
                          ? " · " + txt[i.placementStatus]
                          : "")
                      : kinds[i.kind]}
                  </span>
                  <Link
                    view={i.kind === "followup" ? "followup" : "opening"}
                    params={
                      i.kind === "followup"
                        ? { id: i.opening, task: i.key, mine: q.mine }
                        : {
                            id: i.opening,
                            tab: i.kind === "start" ? "work" : "pipeline",
                          }
                    }
                  >
                    {i.title}
                  </Link>
                  <small>
                    {[i.client, i.titleOfOpening].filter(Boolean).join(" · ")}
                  </small>
                </div>
              </li>
            ))}
          </ol>
          {!data.rows.length && (
            <p className="empty">
              {uiText("這個範圍暫無待辦日程。")}
              <Link view="portfolio">{uiText("查看客戶與職位")}</Link>
            </p>
          )}
          <div className="actions">
            {data.page > 1 && (
              <Link view="today" params={{ ...params, page: data.page - 1 }}>
                {uiText("上一頁")}
              </Link>
            )}
            {data.page * data.size < data.total && (
              <Link view="today" params={{ ...params, page: data.page + 1 }}>
                {uiText("下一頁")}
              </Link>
            )}
          </div>
        </>
      )}
    </>
  );
}
