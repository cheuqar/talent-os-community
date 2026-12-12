"use client";
import { t as uiText } from "./i18n.js";
import { useState } from "react";
import { Field, Select, Form, Note, api, send } from "./common";
export default function Handover({ rows, onChange }) {
  const [chosen, choose] = useState([]),
    [preview, setPreview] = useState(null),
    [error, setError] = useState(""),
    [result, setResult] = useState([]);
  function toggle(id) {
    choose(
      chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id],
    );
    setPreview(null);
    setResult([]);
  }
  async function inspect() {
    setError("");
    setPreview(null);
    try {
      const details = await Promise.all(
        chosen.map((id) => api("opening", { id })),
      );
      const owners = details[0].owners.filter((u) =>
        details.every((o) => o.owners.some((v) => v.id === u.id)),
      );
      setPreview({ details, owners });
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <details>
      <summary>{uiText("交接所選職位")}</summary>
      <div className="fields">
        {rows.map((o) => (
          <Field
            key={o.id}
            label={o.title + " · " + (o.ref || o.client?.name || "")}
            type="checkbox"
            checked={chosen.includes(o.id)}
            onChange={() => toggle(o.id)}
          />
        ))}
      </div>
      <button className="light" disabled={!chosen.length} onClick={inspect}>
        {uiText("預覽交接")}
      </button>
      <Note error>{error}</Note>
      {preview && (
        <>
          <ul>
            {preview.details.map((o) => (
              <li key={o.id}>
                {o.title} · {o.ownerName} ·{" "}
                {
                  Object.values(o.state.placements).filter((p) =>
                    ["pending", "filled"].includes(p.state),
                  ).length
                }{" "}
                {uiText("個安置 ·")}{" "}
                {Object.values(o.state.tasks).filter((t) => !t.done).length}{" "}
                {uiText("項待辦")}
              </li>
            ))}
          </ul>
          {!preview.owners.length ? (
            <Note>{uiText("所選職位沒有共同獲授權的負責人。")}</Note>
          ) : (
            <Form
              submit={uiText("確認交接所選職位")}
              run={async (d, id) => {
                const outcomes = [];
                for (const o of preview.details) {
                  if (result.some((x) => x.id === o.id && x.ok)) {
                    outcomes.push(result.find((x) => x.id === o.id));
                    continue;
                  }
                  try {
                    await send("owner", o.id, d, id + "-" + o.id, o.version);
                    outcomes.push({ id: o.id, title: o.title, ok: true });
                  } catch (e) {
                    outcomes.push({
                      id: o.id,
                      title: o.title,
                      message: e.message,
                    });
                  }
                }
                setResult(outcomes);
                onChange();
                if (outcomes.some((x) => !x.ok))
                  throw Error(
                    uiText("部分職位未能交接。請重新預覽最新負責人及待辦。"),
                  );
              }}
            >
              <Select
                name="owner"
                label={uiText("接手負責人")}
                options={preview.owners.map((u) => [u.id, u.name])}
              />
              <Field name="reason" label={uiText("交接原因")} required />
            </Form>
          )}
        </>
      )}
      <ul>
        {result.map((x) => (
          <li key={x.id}>
            {x.title} · {x.ok ? uiText("已交接") : x.message}
          </li>
        ))}
      </ul>
    </details>
  );
}
