"use client";
import { useState } from "react";
import { api, Link, useData, ErrorOrLoading, Note } from "./common";
export default function Documents() {
  const result = useData("documents"),
    [error, setError] = useState("");
  async function download(id) {
    try {
      const doc = await api("document", { id });
      const bytes = Uint8Array.from(atob(doc.content), (c) => c.charCodeAt(0));
      const href = URL.createObjectURL(
        new Blob([bytes], { type: "application/octet-stream" }),
      );
      const link = document.createElement("a");
      link.href = href;
      link.download = doc.filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <>
      <h1>客戶及職位文件</h1>
      {!result.data ? (
        <ErrorOrLoading result={result} />
      ) : (
        <ul className="rows">
          {result.data.map((doc) => (
            <li key={doc.id}>
              <div>
                <strong>{doc.title}</strong>
                <small>{doc.filename}</small>
                <Link view={doc.kind} params={{ id: doc.target }}>
                  查看{doc.kind === "client" ? "客戶" : "職位"}
                </Link>
              </div>
              <button onClick={() => download(doc.id)}>下載原檔</button>
            </li>
          ))}
          {!result.data.length && <li>暫無可見文件。</li>}
        </ul>
      )}
      <Note error>{error}</Note>
    </>
  );
}
