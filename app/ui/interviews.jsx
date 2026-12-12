"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { interviewPassages } from "../../lib/assistant-workflows.mjs";
import {
  activeOrganization,
  ErrorOrLoading,
  Field,
  Link,
  Note,
  stamp,
  time,
  url,
} from "./common";
import { t } from "./i18n.js";
import {
  groupVoices,
  nameVoice,
  speakerRoleAtReview,
  speakerRoles,
  splitTurn,
  voiceKey,
} from "../../lib/interviews-speakers.mjs";
import "../interviews.css";

function endpoint(params) {
  const org = activeOrganization();
  const q = new URLSearchParams(params);
  if (org) q.set("org", org);
  return "/api/interviews?" + q;
}

async function request(params, body) {
  const form = body instanceof FormData;
  const response = await fetch(endpoint(params), {
    method: body ? "POST" : "GET",
    cache: "no-store",
    headers: body && !form ? { "Content-Type": "application/json" } : {},
    body: !body || form ? body : JSON.stringify(body),
  }).catch(() => {
    throw Error(t("連線中斷。請稍後再試。"));
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data)
    throw Error(data?.error || t("連線中斷。請稍後再試。"));
  return data;
}

function clock(seconds) {
  const whole = Math.floor(seconds || 0);
  return (
    String(Math.floor(whole / 60)).padStart(2, "0") +
    ":" +
    String(whole % 60).padStart(2, "0")
  );
}

function interviewTime(row) {
  return row.recordedAt
    ? t("錄音於 {date}", { date: time(row.recordedAt) })
    : t("上載於 {date}", { date: time(row.uploadedAt) });
}

function useWarnBeforeLeaving(active) {
  useEffect(() => {
    if (!active) return;
    function warn(e) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);
}

function useApplication(openings) {
  const [opening, setOpening] = useState(
    openings.length === 1 ? openings[0].id : "",
  );
  const candidates = openings.find((o) => o.id === opening)?.people || [];
  const [person, setPerson] = useState(
    candidates.length === 1 ? candidates[0].id : "",
  );
  const [consent, setConsent] = useState(false);
  return {
    opening,
    setOpening,
    candidates,
    person,
    setPerson,
    consent,
    setConsent,
  };
}

function ApplicationFields({ openings, selection, disabled }) {
  const { opening, setOpening, candidates, person, setPerson, setConsent } =
    selection;
  return (
    <>
      <Field label={t("職位")}>
        <select
          name="opening"
          required
          disabled={disabled}
          value={opening}
          onChange={(e) => {
            setOpening(e.target.value);
            setPerson("");
            setConsent(false);
          }}
        >
          <option value="">{t("請選擇職位")}</option>
          {openings.map((o) => (
            <option key={o.id} value={o.id}>
              {o.title}
              {o.ref && " · " + o.ref}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t("候選人")}>
        <select
          name="person"
          required
          value={person}
          disabled={!opening || disabled}
          onChange={(e) => {
            setPerson(e.target.value);
            setConsent(false);
          }}
        >
          <option value="">{t("請選擇候選人")}</option>
          {candidates.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.localRef ? " · #" + p.localRef : ""}
            </option>
          ))}
        </select>
      </Field>
    </>
  );
}

function VoiceCount({ value, onChange, disabled }) {
  return (
    <label className="iv-count">
      {t("預計發言人數")}
      <input
        type="number"
        min="1"
        max="100"
        step="1"
        inputMode="numeric"
        placeholder={t("自動")}
        value={value || ""}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function Recorder({ openings, asr, onSaved, onLock }) {
  const selection = useApplication(openings);
  const [speakerCount, setSpeakerCount] = useState("");
  const { person, consent, setConsent } = selection;
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [busy, setBusy] = useState("");
  const [file, setFile] = useState(null);
  const [startedAt, setStartedAt] = useState("");
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const recorder = useRef(null),
    live = useRef(false);
  const filePicker = useRef(null);
  useWarnBeforeLeaving(recording || !!file);
  useEffect(() => onLock(recording || !!busy), [recording, busy, onLock]);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      const r = recorder.current;
      if (r?.state === "recording") r.stop();
      r?.stream.getTracks().forEach((track) => track.stop());
    };
  }, []);
  useEffect(() => {
    if (!recording) return;
    const started = Date.now();
    const timer = setInterval(
      () => setElapsed((Date.now() - started) / 1000),
      500,
    );
    return () => clearInterval(timer);
  }, [recording]);
  useEffect(() => {
    if (!file) return setPreview("");
    const href = URL.createObjectURL(file);
    setPreview(href);
    return () => URL.revokeObjectURL(href);
  }, [file]);

  async function start() {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError(t("這個瀏覽器未能錄音。請使用本機網址或 HTTPS，亦可上載錄音。"));
      return;
    }
    setBusy(t("等待咪高峰許可…"));
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!live.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const r = new MediaRecorder(stream, { audioBitsPerSecond: 96000 });
      recorder.current = r;
      const chunks = [];
      let size = 0;
      r.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
        size += event.data.size;
        if (size >= 127 * 1024 * 1024 && r.state === "recording") {
          r.stop();
          setError(t("錄音接近上限，已自動停止。請儲存後再繼續錄音。"));
        }
      };
      r.onerror = () => setError(t("錄音中斷，請先檢查已錄下的內容。"));
      r.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        if (!live.current) return;
        setRecording(false);
        if (chunks.length)
          setFile(new Blob(chunks, { type: r.mimeType || chunks[0].type }));
        else setError(t("未收到聲音，請檢查咪高峰後再試。"));
      };
      r.start(1000);
      setStartedAt(new Date().toISOString());
      setElapsed(0);
      setRecording(true);
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      setError(t("未能使用咪高峰。請檢查瀏覽器及系統權限，或上載錄音。"));
    } finally {
      setBusy("");
    }
  }

  async function save(event) {
    event.preventDefault();
    if (!file || !consent || !person || busy || recording) return;
    setError("");
    if (file.size > 128 * 1024 * 1024)
      return setError(t("錄音超過 128 MB，請分段上載。"));
    setBusy(t("正在儲存錄音…"));
    try {
      const form = new FormData(event.currentTarget);
      const recordedAt = startedAt || stamp(form.get("originalTime"));
      if (recordedAt) form.set("recordedAt", recordedAt);
      form.delete("originalTime");
      form.set("audio", file, "interview");
      form.set("consent", "true");
      const row = await request({}, form);
      setFile(null);
      onSaved(
        row,
        event.nativeEvent.submitter?.value === "transcribe" && !row.duplicate
          ? { speakerCount }
          : null,
      );
    } catch (e) {
      setError(e.message + " " + t("錄音仍在此頁，可以重試。"));
    } finally {
      setBusy("");
    }
  }

  return (
    <form className="iv-recorder" onSubmit={save}>
      <div className="fields">
        <ApplicationFields
          openings={openings}
          selection={selection}
          disabled={recording || !!busy}
        />
        <Field
          label={t("面談主題")}
          name="title"
          placeholder={t("例如首次電話面談")}
          maxLength={500}
        />
      </div>
      {file && (
        <div className="iv-origin">
          {startedAt ? (
            <small>
              {t("開始錄音時間（香港）")} · {time(startedAt)}
            </small>
          ) : (
            <>
              <Field
                label={t("原錄音時間（香港時間）")}
                name="originalTime"
                type="datetime-local"
                disabled={!!busy}
              />
              <small>
                {file.name} · {t("如不確定，可留空。畫面會標明上載時間。")}
              </small>
            </>
          )}
        </div>
      )}
      <label className="iv-consent">
        <input
          type="checkbox"
          checked={consent}
          disabled={!person || recording || !!busy}
          required
          onChange={(e) => setConsent(e.target.checked)}
        />
        {t("已取得所有參與者同意錄音、在本機轉錄及區分發言者。")}
      </label>
      <div className="actions">
        {recording ? (
          <>
            <button
              type="button"
              className="iv-stop"
              onClick={() => recorder.current.stop()}
            >
              {t("停止錄音")}
            </button>
            <strong role="status">
              {t("錄音中")} {clock(elapsed)}
            </strong>
          </>
        ) : !file ? (
          <>
            <button
              type="button"
              disabled={!person || !consent || !!busy}
              onClick={start}
            >
              {t("開始錄音")}
            </button>
            <button
              type="button"
              className="light"
              disabled={!!busy}
              onClick={() => filePicker.current.click()}
            >
              {t("上載錄音")}
            </button>
            <input
              type="file"
              ref={filePicker}
              hidden
              aria-label={t("選擇錄音檔")}
              accept="audio/*,.webm,.m4a,.mp3,.wav,.ogg,.flac"
              onChange={(e) => {
                if (!e.target.files[0]) return;
                setStartedAt("");
                setConsent(false);
                setFile(e.target.files[0]);
                setError("");
                e.target.value = "";
              }}
            />
            <small>{t("WAV、MP3、M4A、WebM、OGG 或 FLAC，最多 128 MB")}</small>
          </>
        ) : (
          <>
            <audio
              src={preview || undefined}
              aria-label={t("錄音預覽")}
              controls
            />
            {asr.ready && (
              <VoiceCount
                value={speakerCount}
                onChange={setSpeakerCount}
                disabled={!!busy}
              />
            )}
            <button
              value="transcribe"
              disabled={!asr.ready || !person || !consent || !!busy}
            >
              {t("儲存並轉錄")}
            </button>
            <button className="light" disabled={!person || !consent || !!busy}>
              {t("只儲存錄音")}
            </button>
            <button
              className="plain"
              type="button"
              disabled={!!busy}
              onClick={() => {
                setFile(null);
                setStartedAt("");
                setSpeakerCount("");
                setConsent(false);
                setError("");
              }}
            >
              {t("重新選擇")}
            </button>
          </>
        )}
      </div>
      {!asr.ready && (
        <small>
          {t("本機轉錄尚未安裝。可先儲存錄音，稍後再轉錄或人手記錄。")}
        </small>
      )}
      <Note>{busy}</Note>
      <Note error>{error}</Note>
    </form>
  );
}

function stateOf(row) {
  return row.reviewedAt
    ? t("已覆核")
    : row.hasTranscript
      ? t("待覆核")
      : t("待轉錄");
}

function List({ data, q, onSaved }) {
  const writable = data.openings.filter((o) => o.canWrite && o.people.length);
  const [creating, create] = useState(!data.rows.length || q.new === "1");
  const [term, search] = useState("");
  const [locked, lock] = useState(false);
  const rows = data.rows.filter((r) =>
    [r.candidate, r.title || t("面談"), r.openingTitle, r.ref].some((s) =>
      s.toLocaleLowerCase().includes(term.trim().toLocaleLowerCase()),
    ),
  );
  return (
    <>
      <div className="title">
        <h1>{t("面試紀錄")}</h1>
        {!!writable.length && (
          <button
            disabled={locked}
            className={creating ? "light" : ""}
            onClick={() => create(!creating)}
          >
            {creating ? t("收起錄音工具") : t("新增面談")}
          </button>
        )}
      </div>
      {!!writable.length && (
        <div hidden={!creating}>
          <Recorder
            openings={writable}
            asr={data.asr}
            onSaved={onSaved}
            onLock={lock}
          />
        </div>
      )}
      {!!writable.length && (
        <p className="crumb">
          <Link view="interviews" params={{ withdrawn: "1" }}>
            {t("已撤回錄音")}
          </Link>
        </p>
      )}
      {(q.opening || q.person) && (
        <p className="crumb">
          {q.opening && data.openings.length > 0 && (
            <Link view="opening" params={{ id: q.opening }}>
              {data.openings[0].title}
            </Link>
          )}
          {q.person && data.openings.length > 0 && (
            <Link view="talents" params={{ person: q.person }}>
              {data.openings[0].people[0].name}
            </Link>
          )}
          <Link view="interviews">{t("查看全部面談")}</Link>
        </p>
      )}
      {!!data.rows.length && (
        <div className="iv-list-head">
          <strong>
            {rows.length === 1
              ? t("1 次面談")
              : t("{count} 次面談", { count: rows.length })}
          </strong>
          <input
            type="search"
            aria-label={t("搜尋面談")}
            value={term}
            placeholder={t("搜尋候選人、職位或主題")}
            onChange={(e) => search(e.target.value)}
          />
        </div>
      )}
      <ul className="iv-list">
        {rows.map((row) => (
          <li key={row.id}>
            <Link view="interviews" params={{ id: row.id }}>
              <span className="iv-play" aria-hidden="true">
                <svg
                  viewBox="0 0 22 22"
                  width="20"
                  height="20"
                  fill="currentColor"
                >
                  <path d="M7 4l11 7-11 7z" />
                </svg>
              </span>
              <span>
                <strong>{row.candidate}</strong>
                <small>{row.openingTitle}</small>
              </span>
              <span>
                {row.title || t("面談")}
                <small>{interviewTime(row)}</small>
              </span>
              <span className="iv-state" data-done={!!row.reviewedAt}>
                {stateOf(row)}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {!rows.length && (
        <p className="empty">
          {term
            ? t("找不到相符的面談。")
            : writable.length
              ? t("暫無面試紀錄。")
              : t("暫無可見錄音。請先在可管理的職位加入候選人。")}
          {!writable.length && (
            <Link view="portfolio">{t("查看所有職位")}</Link>
          )}
        </p>
      )}
    </>
  );
}

function Withdraw({ row, player }) {
  const [confirmed, confirm] = useState(false);
  const [reason, note] = useState("");
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  async function withdraw(event) {
    event.preventDefault();
    if (!reason.trim() || !confirmed || busy) return;
    wait(true);
    try {
      await request(
        {},
        {
          action: "withdraw",
          id: row.id,
          version: row.version,
          reason,
          confirm: confirmed,
        },
      );
      player.current?.pause();
      if (typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel("talent-interviews");
        channel.postMessage(row.id);
        channel.close();
      }
      location.replace(url("interviews", { withdrawn: "1" }));
    } catch (e) {
      fail(e.message);
      wait(false);
    }
  }
  return (
    <details className="iv-withdraw">
      <summary>{t("撤回錄音")}</summary>
      <form onSubmit={withdraw}>
        <p>
          {t(
            "撤回後將停止播放、轉錄及引用此面談。原檔與紀錄會保留，方便獲授權的主管處理。",
          )}
        </p>
        <Field
          label={t("撤回原因")}
          value={reason}
          onChange={(e) => note(e.target.value)}
          maxLength={500}
          required
          disabled={busy}
        />
        <label className="iv-consent">
          <input
            type="checkbox"
            required
            checked={confirmed}
            disabled={busy}
            onChange={(e) => confirm(e.target.checked)}
          />
          {t("撤回 {person} 於「{opening}」的整段錄音及所有逐字稿版本。", {
            person: row.candidate,
            opening: row.openingTitle,
          })}
        </label>
        <button
          className="iv-stop"
          disabled={busy || !confirmed || !reason.trim()}
        >
          {t("確認撤回錄音")}
        </button>
        <Note error>{error}</Note>
      </form>
    </details>
  );
}

function Restore({ row, openings, onSaved }) {
  const selection = useApplication(openings);
  const { opening, person, consent, setConsent } = selection;
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const correcting = opening !== row.opening || person !== row.person;
  async function restore(event) {
    event.preventDefault();
    if (busy || !person || !consent) return;
    wait(true);
    try {
      onSaved(
        await request(
          {},
          { action: "restore", id: row.id, opening, person, consent },
        ),
      );
    } catch (e) {
      fail(e.message);
      wait(false);
    }
  }
  return (
    <details className="iv-recover">
      <summary>
        {row.candidate} · {row.openingTitle} {row.ref && " · " + row.ref} ·{" "}
        {interviewTime(row)}
      </summary>
      <small>
        {t("{author} 於 {date} 撤回", {
          author: row.withdrawnBy,
          date: time(row.withdrawnAt),
        })}
      </small>
      <p>{row.reason}</p>
      <form onSubmit={restore}>
        <div className="fields">
          <ApplicationFields
            openings={openings}
            selection={selection}
            disabled={busy}
          />
        </div>
        {person && (
          <p>
            {correcting
              ? t(
                  "更正申請時只會複製錄音和原錄音時間。原有主題及逐字稿會維持封存。",
                )
              : t("恢復後須重新覆核逐字稿。")}
          </p>
        )}
        <label className="iv-consent">
          <input
            type="checkbox"
            required
            checked={consent}
            disabled={!person || busy}
            onChange={(e) => setConsent(e.target.checked)}
          />
          {t(
            "已就所選申請重新取得所有參與者同意，准許保留錄音、本機轉錄及區分發言者。",
          )}
        </label>
        <button disabled={busy || !person || !consent}>
          {person && correcting ? t("更正申請並恢復錄音") : t("恢復錄音")}
        </button>
        <Note error>{error}</Note>
      </form>
    </details>
  );
}

function Recovery({ data, onSaved }) {
  return (
    <>
      <p className="crumb">
        <Link view="interviews">{t("面試紀錄")}</Link>
      </p>
      <h1>{t("已撤回錄音")}</h1>
      {data.withdrawn.length ? (
        <p>
          {t(
            "撤回期間無法播放或查閱逐字稿。請先核對申請，待所有參與者重新同意後才恢復錄音。",
          )}
        </p>
      ) : (
        <p className="empty">{t("沒有待處理的撤回錄音。")}</p>
      )}
      {data.withdrawn.map((row) => (
        <Restore
          key={row.id}
          row={row}
          openings={data.openings}
          onSaved={onSaved}
        />
      ))}
    </>
  );
}

function Transcript({ initial, q, run }) {
  const [speakerCount, setSpeakerCount] = useState(run?.speakerCount || "");
  const [row, setRow] = useState(initial);
  const [removed, setRemoved] = useState(false);
  const [segments, setSegments] = useState(initial.segments);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState(
    initial.duplicate ? t("這段錄音已儲存，已開啟原有面談。") : "",
  );
  const [editing, setEditing] = useState(false);
  const [current, setCurrent] = useState(Number(q.t) || 0);
  const player = useRef(null);
  const started = useRef(false);
  const historical = row.selected !== row.version;
  const revision = row.versions.find((v) => v.version === row.selected);
  const passage = useMemo(
    () =>
      !historical && revision?.reviewed
        ? interviewPassages(row).find((p) => p.candidateLines > 0)
        : null,
    [row, historical, revision],
  );
  const dirty = segments !== row.segments;
  const canEdit = row.canWrite && !historical;
  useWarnBeforeLeaving(dirty && !removed);
  useEffect(() => {
    if (removed) return;
    const audio = player.current;
    let live = true;
    function close() {
      if (!live) return;
      audio.pause();
      setRemoved(true);
    }
    const channel =
      typeof BroadcastChannel === "undefined"
        ? null
        : new BroadcastChannel("talent-interviews");
    if (channel)
      channel.onmessage = (e) => {
        if (e.data === row.id) close();
      };
    let pending = false;
    async function verify() {
      if (pending || !live) return;
      pending = true;
      try {
        const r = await fetch(endpoint({ available: row.id }), {
          cache: "no-store",
        });
        if ([401, 403, 404].includes(r.status)) close();
      } catch {
        // Do not present a temporary network interruption as a withdrawal.
        if (live) audio.pause();
      } finally {
        pending = false;
      }
    }
    // Recheck already-buffered audio in other browsers as playback proceeds.
    const timer = setInterval(() => {
      if (!audio.paused) verify();
    }, 2000);
    audio.addEventListener("play", verify);
    window.addEventListener("focus", verify);
    return () => {
      live = false;
      channel?.close();
      clearInterval(timer);
      audio.removeEventListener("play", verify);
      window.removeEventListener("focus", verify);
    };
  }, [row.id, removed]);
  const labels = [...new Set(segments.map((s) => s.speaker).filter(Boolean))];
  const voices = groupVoices(segments);
  const flagged = segments.filter((s) => s.overlap || s.uncertain).length;
  const colors = new Map(voices.map((g, i) => [g.key, i % 6]));

  function speakerName(value) {
    if (value === row.candidate) return value;
    if (/^(speaker|unknown|發言者)$/i.test(value)) return t("未分組");
    const number = /^(?:發言者|speaker)[ _-]*(\d+)$/i.exec(value)?.[1];
    if (number) return t("發言者 {n}", { n: number });
    return ["招聘顧問", "面試官", "候選人"].includes(value) ? t(value) : value;
  }
  const roleNames = {
    candidate: t("候選人"),
    interviewer: t("面試官"),
    unidentified: t("身分未確認"),
  };
  const reviewRole = (s) =>
    s.speakerRole ??
    (s.overlap || s.uncertain
      ? "unidentified"
      : speakerRoleAtReview(s.speaker, row.candidate));

  async function submit(action) {
    if (busy) return;
    if (
      action === "transcribe" &&
      speakerCount !== "" &&
      (!Number.isInteger(+speakerCount) ||
        +speakerCount < 1 ||
        +speakerCount > 100)
    ) {
      setError(t("發言人數請選自動，或輸入 1 至 100 的整數。"));
      return;
    }
    setBusy(
      action === "transcribe"
        ? t("已儲存錄音，正在本機轉錄及區分發言者…")
        : t("儲存中…"),
    );
    setMessage("");
    setError("");
    try {
      const saved = await request(
        {},
        {
          action,
          id: row.id,
          version: row.version,
          speakerCount:
            action === "transcribe" ? Number(speakerCount) : undefined,
          segments:
            action === "transcribe"
              ? undefined
              : action === "review"
                ? segments.map((s) => ({ ...s, speakerRole: reviewRole(s) }))
                : segments,
        },
      );
      if (q.revision)
        history.replaceState(null, "", url("interviews", { id: row.id }));
      setRow({ ...saved, title: row.title, openingTitle: row.openingTitle });
      setSegments(saved.segments);
      setEditing(false);
      setMessage(
        action === "transcribe"
          ? t("已完成轉錄。請對照錄音，確認發言者和內容。")
          : action === "review"
            ? t("已完成人手覆核。")
            : t("已儲存草稿。"),
      );
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }
  useEffect(() => {
    if (Number(q.t) > 0 && Number.isFinite(Number(q.t))) {
      document
        .querySelector('.iv-lines [aria-current="true"]')
        ?.scrollIntoView({ block: "center" });
    }
    if (run && !started.current) {
      started.current = true;
      submit("transcribe");
    }
  }, [run, q.t]);

  function change(index, patch) {
    setSegments(segments.map((s, i) => (i === index ? { ...s, ...patch } : s)));
    setMessage("");
  }
  function split(index, button) {
    const box = button.closest(".iv-edit").querySelector("textarea");
    const next = splitTurn(
      segments,
      index,
      Number(player.current.currentTime.toFixed(3)),
      box.selectionStart,
    );
    if (!next) {
      setError(t("請先將播放時間停在換人處，再將文字游標放在兩段說話之間。"));
      box.focus();
      return;
    }
    player.current.pause();
    setSegments(next);
    setError("");
    setMessage(t("已分成兩段。請核對時間，並為後一段填寫發言者。"));
  }
  function applyVoice(e, group) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const label = form.get("name").trim() || group.first.speaker;
    setSegments(nameVoice(segments, group.key, label, form.get("role")));
    e.currentTarget.reset();
    setMessage(
      t("已套用至 {n} 段。請儲存草稿或確認覆核。", { n: group.count }),
    );
    setError("");
  }
  function add() {
    const start = Number(player.current.currentTime.toFixed(3));
    const end = Math.min(player.current.duration || Infinity, start + 5);
    if (end <= start)
      return setError(t("錄音已結束，請先選擇較早的播放位置。"));
    const item = { start, end: Number(end.toFixed(3)), speaker: "", text: "" };
    setSegments([...segments, item].sort((a, b) => a.start - b.start));
    setEditing(true);
    setMessage("");
  }
  function play(start) {
    player.current.currentTime = start;
    player.current
      .play()
      .catch(() => setError(t("未能播放此格式，請檢查瀏覽器的音訊支援。")));
  }
  if (removed)
    return (
      <>
        <p>{t("此面談已撤回，或你已沒有查閱權限。")}</p>
        <Link view="interviews">{t("面試紀錄")}</Link>
      </>
    );
  return (
    <>
      <p className="crumb">
        <Link view="interviews">{t("面試紀錄")}</Link> ／
        <Link view="opening" params={{ id: row.opening }}>
          {row.openingTitle}
        </Link>{" "}
        ／
        <Link view="talents" params={{ person: row.person }}>
          {row.candidate}
        </Link>
      </p>
      <div className="title">
        <h1>{row.candidate}</h1>
        <span className="iv-state" data-done={!!row.reviewedAt && !historical}>
          {historical ? t("歷史版本") : stateOf(row)}
        </span>
      </div>
      <div className="iv-player">
        <div>
          <strong>{row.title || t("面談")}</strong>
          <small>
            {interviewTime(row)} · {row.createdBy}
          </small>
        </div>
        <audio
          controls
          ref={player}
          aria-label={t("播放面試錄音")}
          preload="metadata"
          src={endpoint({ audio: row.id })}
          onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => {
            if (Number(q.t) > 0 && Number.isFinite(Number(q.t)))
              e.currentTarget.currentTime = Number(q.t);
          }}
          onError={() =>
            setError(t("未能播放錄音，請檢查登入狀態或錄音格式。"))
          }
        />
      </div>
      {canEdit && !editing && <Withdraw row={row} player={player} />}
      <div className="iv-transcript-head">
        <div>
          <h2>{t("逐字稿")}</h2>
          {revision && (
            <small>
              {t(revision.provider)} · {t("第 {n} 版", { n: revision.version })}{" "}
              ·{" "}
              {revision.reviewed
                ? t("由 {author} 覆核", { author: revision.author })
                : t("由 {author} 儲存", { author: revision.author })}{" "}
              · {time(revision.savedAt)}
            </small>
          )}
        </div>
        <div className="actions">
          {passage && !editing && !busy && (
            <Link
              view="assistant"
              params={{
                workflow: "interview-debrief",
                opening: row.opening,
                person: row.person,
                interview: row.id,
                revision: row.selected,
                part: passage.part,
              }}
            >
              {t("面試回顧與跟進")}
            </Link>
          )}
          {row.versions.length > 1 && (
            <select
              aria-label={t("逐字稿版本")}
              value={row.selected}
              disabled={!!busy}
              onChange={(e) =>
                location.assign(
                  url("interviews", { id: row.id, revision: e.target.value }),
                )
              }
            >
              {row.versions.map((v) => (
                <option key={v.version} value={v.version}>
                  {t("第 {n} 版", { n: v.version })} ·{" "}
                  {v.reviewed ? t("已覆核") : t("草稿")}
                  {v.version === row.version && t("（最新）")}
                </option>
              ))}
            </select>
          )}
          {canEdit && !editing && (
            <>
              {row.asr.ready && (
                <VoiceCount
                  value={speakerCount}
                  onChange={setSpeakerCount}
                  disabled={!!busy}
                />
              )}
              <button
                className={segments.length ? "light" : ""}
                disabled={!!busy || !row.asr.ready}
                onClick={() => submit("transcribe")}
              >
                {row.hasTranscript
                  ? t("重新轉錄")
                  : error
                    ? t("重試轉錄")
                    : t("開始轉錄")}
              </button>
              <button
                disabled={!!busy}
                onClick={() => (segments.length ? setEditing(true) : add())}
              >
                {segments.length ? t("編輯及覆核") : t("人手記錄")}
              </button>
            </>
          )}
        </div>
      </div>
      {canEdit && !editing && (
        <small>
          {row.asr.ready
            ? row.hasTranscript
              ? t("重新轉錄會保留舊版本。新稿須核對發言者及內容。")
              : t("{provider} 會按聲音分組，請核對每位發言者。", {
                  provider: t(row.asr.provider),
                })
            : t("本機轉錄尚未安裝。錄音已儲存，可先人手記錄。")}
        </small>
      )}
      {!!segments.length && (
        <section className="iv-voices" aria-label={t("這次面談的發言者")}>
          <div className="iv-voices-heading">
            <strong>
              {voices.length === 1
                ? t("1 位發言者")
                : t("{count} 位發言者", { count: voices.length })}{" "}
              ·{" "}
              {segments.length === 1
                ? t("1 段")
                : t("{n} 段", { n: segments.length })}
            </strong>
            {canEdit && !editing && !!voices.length && (
              <button
                type="button"
                className="light"
                disabled={!!busy}
                onClick={() => setEditing(true)}
              >
                {t("為發言者命名")}
              </button>
            )}
          </div>
          {!editing && (
            <div className="iv-voice-samples">
              {voices.map((group) => (
                <button
                  key={group.key}
                  type="button"
                  className={"iv-sample iv-voice-" + colors.get(group.key)}
                  aria-label={t("試聽 {name} 的第一段", {
                    name: speakerName(group.first.speaker),
                  })}
                  onClick={() => play(group.first.start)}
                >
                  <span aria-hidden="true">▶</span>
                  <span>{speakerName(group.first.speaker)}</span>
                  <small>
                    {clock(group.first.start)} ·{" "}
                    {group.count === 1
                      ? t("1 段")
                      : t("{n} 段", { n: group.count })}
                  </small>
                </button>
              ))}
            </div>
          )}
          {voices.length < 2 && !editing && (
            <small>
              {canEdit
                ? t(
                    "如多人說話被合併，請輸入預計人數再轉錄，或在編輯時手動拆段。",
                  )
                : t("此版本沒有分開多位發言者。可請職位主管用原錄音重新轉錄。")}
            </small>
          )}
          {!!flagged && (
            <small className="iv-flag">
              {t("有 {n} 段聲音重疊或難以區分。請逐段聆聽後才確認身分。", {
                n: flagged,
              })}
            </small>
          )}
          {editing && (
            <>
              <small>
                {t(
                  "聆聽後輸入名稱及身分，只會套用至本次面談的相同聲線。每段仍可個別修改。",
                )}{" "}
                {t(
                  "批次只會填寫尚未確認的身分。已核對或有標記的段落請逐段更改。",
                )}
              </small>
              {voices.map((group) => (
                <form
                  key={group.key + ":" + group.first.speaker}
                  className="iv-voice-form"
                  onSubmit={(e) => applyVoice(e, group)}
                >
                  <button
                    type="button"
                    className={"iv-sample iv-voice-" + colors.get(group.key)}
                    aria-label={t("試聽 {name} 的第一段", {
                      name: speakerName(group.first.speaker),
                    })}
                    onClick={() => play(group.first.start)}
                  >
                    <span aria-hidden="true">▶</span>{" "}
                    {speakerName(group.first.speaker)} ·{" "}
                    {clock(group.first.start)}
                  </button>
                  <input
                    name="name"
                    list="iv-speakers"
                    maxLength={100}
                    disabled={!!busy}
                    aria-label={t("{name} 的新名稱", {
                      name: speakerName(group.first.speaker),
                    })}
                    placeholder={t("輸入新名稱")}
                  />
                  <select
                    name="role"
                    disabled={!!busy || !group.open}
                    aria-label={t("{name} 的身分", {
                      name: speakerName(group.first.speaker),
                    })}
                    defaultValue=""
                  >
                    <option value="">{t("保留各段身分")}</option>
                    {speakerRoles.map((role) => (
                      <option key={role} value={role}>
                        {roleNames[role]}
                      </option>
                    ))}
                  </select>
                  <button className="light" disabled={!!busy}>
                    {group.count === 1
                      ? t("套用至 1 段")
                      : t("套用至 {n} 段", { n: group.count })}
                  </button>
                </form>
              ))}
            </>
          )}
        </section>
      )}
      {editing && (
        <>
          <div className="actions">
            <button
              type="button"
              className="light"
              disabled={!!busy}
              onClick={add}
            >
              {t("在播放位置加一段")}
            </button>
            <small>
              {t(
                "如多人說話混在同一段，請暫停於換人處，把游標放在相應字句之間，然後按「拆成兩段」。",
              )}
            </small>
            <datalist id="iv-speakers">
              {[
                ...new Set([
                  t("招聘顧問"),
                  row.candidate,
                  ...labels.map(speakerName),
                ]),
              ].map((label) => (
                <option key={label} value={label} />
              ))}
            </datalist>
          </div>
        </>
      )}
      <Note>{busy || message}</Note>
      <Note error>{error}</Note>
      <ol className="iv-lines">
        {segments.map((s, i) => (
          <li
            key={i}
            className={"iv-turn iv-voice-" + colors.get(voiceKey(s))}
            aria-current={
              current >= s.start && current < s.end ? "true" : undefined
            }
          >
            <button
              type="button"
              className="iv-time"
              aria-label={t("由 {time} 播放第 {n} 段", {
                time: clock(s.start),
                n: i + 1,
              })}
              onClick={() => play(s.start)}
            >
              {clock(s.start)}
              <small>{clock(s.end)}</small>
            </button>
            {editing ? (
              <div className="iv-edit">
                <div className="iv-speaker-fields">
                  <input
                    aria-label={t("第 {n} 段發言者", { n: i + 1 })}
                    value={speakerName(s.speaker)}
                    list="iv-speakers"
                    maxLength={100}
                    placeholder={t("發言者")}
                    disabled={!!busy}
                    onChange={(e) =>
                      change(i, {
                        speaker: e.target.value,
                        voiceId: undefined,
                        speakerRole: undefined,
                        roleLocked: undefined,
                      })
                    }
                  />
                  <select
                    aria-label={t("第 {n} 段發言者身分", { n: i + 1 })}
                    value={reviewRole(s)}
                    disabled={!!busy}
                    onChange={(e) =>
                      change(i, {
                        speakerRole: e.target.value,
                        roleLocked: true,
                      })
                    }
                  >
                    {speakerRoles.map((role) => (
                      <option key={role} value={role}>
                        {roleNames[role]}
                      </option>
                    ))}
                  </select>
                  {s.roleLocked && <small>{t("已個別確認")}</small>}
                  {(s.overlap || s.uncertain) && (
                    <small className="iv-flag">
                      {s.overlap ? t("說話重疊") : t("聲線待確認")}
                    </small>
                  )}
                </div>
                <textarea
                  aria-label={t("第 {n} 段內容", { n: i + 1 })}
                  value={s.text}
                  rows={3}
                  maxLength={16000}
                  disabled={!!busy}
                  onChange={(e) => change(i, { text: e.target.value })}
                />
                <div className="iv-bounds">
                  <label>
                    {t("開始（秒）")}
                    <input
                      type="number"
                      min="0"
                      step="0.001"
                      value={s.start}
                      disabled={!!busy}
                      onChange={(e) =>
                        change(i, { start: Number(e.target.value) })
                      }
                    />
                  </label>
                  <label>
                    {t("結束（秒）")}
                    <input
                      type="number"
                      min="0"
                      step="0.001"
                      value={s.end}
                      disabled={!!busy}
                      onChange={(e) =>
                        change(i, { end: Number(e.target.value) })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    className="light"
                    disabled={!!busy}
                    onClick={(e) => split(i, e.currentTarget)}
                  >
                    {t("拆成兩段")}
                  </button>
                  <button
                    className="plain"
                    disabled={!!busy}
                    onClick={() =>
                      setSegments(segments.filter((_, j) => j !== i))
                    }
                  >
                    {t("移除這段")}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <strong
                  className={"iv-speaker iv-voice-" + colors.get(voiceKey(s))}
                >
                  <span>{speakerName(s.speaker) || t("待確認")}</span>
                  {(s.overlap || s.uncertain) && (
                    <small className="iv-flag">
                      {s.overlap ? t("說話重疊") : t("聲線待確認")}
                    </small>
                  )}
                  {s.speakerRole &&
                    roleNames[s.speakerRole] !== speakerName(s.speaker) && (
                      <small>{roleNames[s.speakerRole]}</small>
                    )}
                </strong>
                <div>
                  <p>{s.text}</p>
                  {s.rawText && (
                    <details className="iv-original">
                      <summary>{t("查看原文")}</summary>
                      {s.rawText}
                    </details>
                  )}
                </div>
              </>
            )}
          </li>
        ))}
      </ol>
      {editing && (
        <div className="iv-commit">
          <small>
            {t(
              "請核對每段時間、發言者、身分及內容。未能辨認時請選「身分未確認」。只有最新已覆核版本可供招聘助理選用。",
            )}
          </small>
          <div className="actions">
            <button
              disabled={!!busy || !segments.length}
              onClick={() => submit("review")}
            >
              {t("確認已覆核")}
            </button>
            <button
              className="light"
              disabled={!!busy || !segments.length}
              onClick={() => submit("save")}
            >
              {t("儲存草稿")}
            </button>
            <button
              className="plain"
              disabled={!!busy}
              onClick={() => {
                setSegments(row.segments);
                setEditing(false);
                setError("");
              }}
            >
              {t("取消編輯")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export default function Interviews({ q = {} }) {
  const [result, set] = useState({});
  const params = new URLSearchParams();
  for (const k of ["id", "opening", "person", "revision", "withdrawn"])
    if (q[k]) params.set(k, q[k]);
  const key = params.toString();
  useEffect(() => {
    let live = true;
    request(key)
      .then((data) => live && set({ data }))
      .catch((e) => live && set({ error: e.message }));
    return () => {
      live = false;
    };
  }, [key]);
  function onSaved(data, run) {
    history.replaceState(null, "", url("interviews", { id: data.id }));
    set({ data, run });
    window.scrollTo(0, 0);
  }
  return (
    <section className="iv">
      {!result.data ? (
        <ErrorOrLoading result={result} />
      ) : result.data.withdrawn ? (
        <Recovery data={result.data} onSaved={onSaved} />
      ) : result.data.id ? (
        <Transcript initial={result.data} q={q} run={result.run} />
      ) : (
        <List data={result.data} q={q} onSaved={onSaved} />
      )}
    </section>
  );
}
