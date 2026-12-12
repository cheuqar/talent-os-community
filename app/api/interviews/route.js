import { errorText, requestLanguage } from "../../../lib/locale.mjs";
import { contentLookup } from "../../../lib/localized-content.mjs";
import { cookies } from "next/headers";
import { boundedBody } from "../../../lib/request-body.mjs";
import { organizationSession } from "../../../lib/organizations.mjs";
import { actor, Problem, requireThat as check } from "../../../lib/store.mjs";
import { asrStatus, transcribeAudio } from "../../../lib/interviews-asr.mjs";
import {
  audioForTranscription,
  audioLimit,
  checkPlaybackAccess,
  checkTranscriptionAccess,
  interview,
  interviewAudio,
  interviews,
  importInterview,
  restoreInterview,
  saveTranscript,
  withdrawInterview,
  withdrawnInterviews,
} from "../../../lib/interviews.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const privateHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};
const reply = (data, status = 200) =>
  Response.json(data, { status, headers: privateHeaders });

function interviewReply(db, request, data, status = 200) {
  const display = contentLookup(db, requestLanguage(request));
  for (const row of data.rows || [data]) {
    row.title = display(row.title);
    row.openingTitle = display(row.openingTitle);
    row.createdBy = display(row.createdBy);
    row.reviewer = display(row.reviewer);
    for (const version of row.versions || []) version.author = display(version.author);
  }
  for (const opening of data.openings || []) opening.title = display(opening.title);
  return reply({ ...data, asr: asrStatus() }, status);
}

async function withSession(request, run) {
  let db;
  try {
    const q = Object.fromEntries(new URL(request.url).searchParams);
    const organization = request.headers.get("x-talent-organization");
    // Native <audio> elements cannot send the custom profile header.
    check(
      !q.org || !organization || q.org === organization,
      "機構資料不符。",
      400,
    );
    const session = organizationSession(organization || q.org);
    db = session.db;
    const token = (await cookies()).get(session.cookie)?.value;
    const current = () => actor(db, token);
    return await run(db, current(), q, current);
  } catch (e) {
    const msg = (text) => errorText(requestLanguage(request), text);
    if (e instanceof Problem) return reply({ error: msg(e.message) }, e.status);
    if (e instanceof SyntaxError)
      return reply({ error: msg("資料格式無效。") }, 400);
    console.error("Interview error:", e.code || e.name);
    return reply({ error: msg("未能讀取或儲存面談。請再試一次。") }, 500);
  } finally {
    db?.close();
  }
}

export function GET(request) {
  return withSession(request, (db, a, q) =>
    db.transaction(() => {
      if (q.audio) {
        const part = interviewAudio(
          db,
          a,
          q.audio,
          request.headers.get("range"),
        );
        const headers = { ...privateHeaders, "Accept-Ranges": "bytes" };
        if (part.status === 416)
          return new Response(null, {
            status: 416,
            headers: { ...headers, "Content-Range": "bytes */" + part.size },
          });
        if (part.status === 206)
          headers["Content-Range"] =
            "bytes " + part.start + "-" + part.end + "/" + part.size;
        return new Response(part.bytes, {
          status: part.status,
          headers: {
            ...headers,
            "Content-Type": part.mime,
            "Content-Length": String(part.bytes.length),
          },
        });
      }
      if (q.available) {
        checkPlaybackAccess(db, a, q.available);
        return reply({ available: true });
      }
      if (q.withdrawn === "1") return reply(withdrawnInterviews(db, a));
      const data = q.id
        ? interview(db, a, q.id, q.revision)
        : interviews(db, a, q);
      return interviewReply(db, request, data);
    })(),
  );
}

export function POST(request) {
  return withSession(request, async (db, _a, _q, current) => {
    const origin = request.headers.get("origin");
    check(
      !origin ||
        (URL.canParse(origin) &&
          new URL(origin).host === request.headers.get("host")),
      "請從工作區送出操作。",
      403,
    );
    const type = request.headers.get("content-type")?.split(";")[0];
    if (type === "multipart/form-data") {
      const upload = boundedBody(request, audioLimit + 65536, "請選擇 128 MB 以內的錄音。");
      const form = await upload.formData().catch((error) => {
        if (error instanceof Problem) throw error;
        throw new Problem(400, "請選擇有效的錄音檔。");
      });
      const file = form.get("audio");
      check(
        file && typeof file.arrayBuffer === "function",
        "請提供錄音。",
        422,
      );
      const bytes = Buffer.from(await file.arrayBuffer());
      const row = importInterview(db, current(), {
        opening: form.get("opening"),
        person: form.get("person"),
        consent: form.get("consent") === "true",
        title: form.get("title"),
        recordedAt: form.get("recordedAt"),
        bytes,
      });
      return interviewReply(db, request, row, row.duplicate ? 200 : 201);
    }
    check(type === "application/json", "資料格式無效。", 415);
    const body = await boundedBody(request, 16 * 1024 * 1024, "逐字稿過大。").json();
    check(body && typeof body.id === "string", "請選擇面談。", 422);
    const { id, version, action } = body;
    if (action === "withdraw")
      return reply(withdrawInterview(db, current(), body));
    if (action === "restore") {
      const row = restoreInterview(db, current(), body);
      return interviewReply(db, request, row);
    }
    if (action === "transcribe") {
      const audio = db.transaction(() =>
        audioForTranscription(db, current(), id, version),
      )();
      const { segments, provider } = await transcribeAudio(
        { ...audio, speakerCount: body.speakerCount },
        () => checkTranscriptionAccess(db, current(), id, version),
      );
      // Revalidate session, scope and version after potentially lengthy inference.
      const row = saveTranscript(
        db,
        current(),
        { id, version, segments },
        provider,
      );
      return interviewReply(db, request, row);
    }
    check(action === "save" || action === "review", "不明操作。", 422);
    const row = saveTranscript(db, current(), {
      id,
      version,
      segments: body.segments,
      reviewed: action === "review",
    });
    return interviewReply(db, request, row);
  });
}
