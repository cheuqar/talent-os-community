import { errorText, requestLanguage } from "../../../lib/locale.mjs";
import { cookies } from "next/headers";
import { organizationSession } from "../../../lib/organizations.mjs";
import { documentFile } from "../../../lib/documents.mjs";
import {
  candidateCv,
  maxCvBytes,
  ownsProfile,
  parseCvVersion,
  replaceCv,
  restoreCv,
} from "../../../lib/talent.mjs";
import { actor, Problem, requireThat as check } from "../../../lib/store.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};

async function withFile(request, run) {
  let db;
  try {
    const url = new URL(request.url);
    const org = url.searchParams.get("org");
    const header = request.headers.get("x-talent-organization");
    check(!org || !header || org === header, "機構資料不一致。", 400);
    const session = organizationSession(org || header);
    db = session.db;
    const token = (await cookies()).get(session.cookie)?.value;
    const current = () => actor(db, token);
    current();
    return await run(db, current, url.searchParams);
  } catch (e) {
    const known = e instanceof Problem;
    if (!known) console.error("Attachment error:", e.code || e.name);
    return Response.json(
      {
        error: errorText(
          requestLanguage(request),
          known ? e.message : "未能讀取或儲存文件。",
        ),
      },
      { status: known ? e.status : 500, headers },
    );
  } finally {
    db?.close();
  }
}

export function GET(request) {
  return withFile(request, (db, current, q) => {
    const id = q.get("id");
    const kind = q.get("kind");
    check(id && ["cv", "document"].includes(kind), "找不到文件。", 404);
    const file = db.transaction(() =>
      kind === "cv"
        ? candidateCv(
            db,
            current(),
            id,
            q.has("version") ? parseCvVersion(q.get("version")) : null,
          )
        : documentFile(db, current(), id),
    )();
    const encoded = encodeURIComponent(file.filename.toWellFormed()).replace(
      /['()*]/g,
      (c) => "%" + c.charCodeAt(0).toString(16),
    );
    return new Response(new Uint8Array(file.bytes), {
      headers: {
        ...headers,
        "Content-Type":
          kind === "cv" ? "application/pdf" : "application/octet-stream",
        "Content-Disposition": "attachment; filename*=UTF-8''" + encoded,
        "Content-Length": String(file.bytes.length),
      },
    });
  });
}

export function POST(request) {
  return withFile(request, async (db, current, q) => {
    const origin = request.headers.get("origin");
    check(
      !origin ||
        (URL.canParse(origin) &&
          new URL(origin).host === request.headers.get("host")),
      "請從工作區上載履歷。",
      403,
    );
    const person = q.get("id");
    check(
      q.get("kind") === "cv" && person && ownsProfile(db, current(), person),
      "沒有此項操作權限。",
      403,
    );
    const expected = parseCvVersion(request.headers.get("x-cv-version"), true);
    if (q.has("restore")) {
      check(
        !request.headers.has("x-file-name") &&
          !request.headers.has("content-type") &&
          Number(request.headers.get("content-length") || 0) === 0,
        "還原履歷時請勿同時上載檔案。",
        422,
      );
      const version = parseCvVersion(q.get("restore"));
      const restored = db
        .transaction(() => restoreCv(db, current(), person, version, expected))
        .immediate();
      return Response.json({ ok: true, ...restored }, { headers });
    }
    check(
      request.headers.get("content-type")?.split(";")[0] === "application/pdf",
      "請選擇 PDF 履歷。",
      415,
    );
    check(
      Number(request.headers.get("content-length") || 0) <= maxCvBytes,
      "履歷檔案上限為 10 MB。",
      413,
    );
    let filename;
    try {
      filename = decodeURIComponent(request.headers.get("x-file-name") || "");
    } catch {
      throw new Problem(422, "無效檔案名稱。");
    }
    const reader = request.body?.getReader();
    check(reader, "請選擇 PDF 履歷。", 422);
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxCvBytes) {
          await reader.cancel();
          throw new Problem(413, "履歷檔案上限為 10 MB。");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = Buffer.concat(chunks);
    // Logout, expiry or account changes during the upload apply to the write.
    const saved = db
      .transaction(() =>
        replaceCv(db, current(), person, filename, bytes, expected),
      )
      .immediate();
    return Response.json({ ok: true, ...saved }, { headers });
  });
}
