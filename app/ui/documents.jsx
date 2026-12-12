"use client";
import { t as uiText, quantity } from "./i18n.js";
import { useState } from "react";
import { attachmentUrl, ErrorOrLoading, Field, Link, useData } from "./common";

export default function Documents() {
  const result = useData("documents"),
    [term, setTerm] = useState(""),
    [kind, setKind] = useState("");
  const match = term.trim().toLocaleLowerCase();
  const rows = result.data?.filter(
    (d) =>
      (!kind || d.kind === kind) &&
      [d.title, d.filename].some((v) => v.toLocaleLowerCase().includes(match)),
  );
  return (
    <>
      <h1>{uiText("客戶及職位文件")}</h1>
      <div className="filters">
        <Field
          type="search"
          label={uiText("搜尋文件")}
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder={uiText("文件名稱或檔案名稱")}
        />
        <Field label={uiText("文件類別")}>
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">{uiText("全部文件")}</option>
            <option value="client">{uiText("客戶資料")}</option>
            <option value="opening">{uiText("職位文件")}</option>
          </select>
        </Field>
      </div>
      {!rows ? (
        <ErrorOrLoading result={result} />
      ) : (
        <>
          <p className="caption">{quantity(rows.length, "document")}</p>
          <ul className="rows">
            {rows.map((doc) => (
              <li key={doc.id}>
                <div>
                  <strong>{doc.title}</strong>
                  <small>{doc.filename}</small>
                  <Link view={doc.kind} params={{ id: doc.target }}>
                    {uiText("查看")}
                    {doc.kind === "client" ? uiText("客戶") : uiText("職位")}
                  </Link>
                </div>
                <a
                  className="button light"
                  href={attachmentUrl("document", doc.id)}
                  download
                >
                  {uiText("下載原檔")}
                </a>
              </li>
            ))}
          </ul>
          {!rows.length && (
            <p className="empty">
              {term || kind
                ? uiText("沒有相符的文件。")
                : uiText("暫無可見文件。")}
            </p>
          )}
        </>
      )}
    </>
  );
}
