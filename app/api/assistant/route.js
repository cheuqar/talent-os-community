import { requestLanguage, errorText } from "../../../lib/locale.mjs";
import { cookies } from "next/headers";
import { organizationSession } from "../../../lib/organizations.mjs";
import { actor, Problem, requireThat as check } from "../../../lib/store.mjs";
import {
  assistantOptions,
  approvedEvidence,
  authorizeEvidence,
  previewEvidence,
} from "../../../lib/assistant.mjs";
import { askModel } from "../../../lib/assistant-models.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function reply(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function failure(error, request) {
  const message = (text) => errorText(requestLanguage(request), text);
  if (error instanceof Problem)
    return reply({ error: message(error.message) }, error.status);
  if (error instanceof SyntaxError)
    return reply({ error: message("資料格式無效。") }, 400);
  return reply({ error: message("未能讀取招聘資料，請稍後再試。") }, 500);
}

async function scoped(request, read) {
  const jar = await cookies();
  const { db, cookie } = organizationSession(
    request.headers.get("x-talent-organization"),
  );
  try {
    const token = jar.get(cookie)?.value;
    // A restored copy can contain the same session and source IDs. Bind
    // approvals and source pins to the resolved organisation as well.
    const binding = cookie === "talent_session" ? token : { cookie, token };
    return db.transaction(() => read(db, actor(db, token), binding))();
  } finally {
    db.close();
  }
}

export async function GET(request) {
  try {
    const query = Object.fromEntries(new URL(request.url).searchParams);
    return reply(
      await scoped(request, (db, a) => assistantOptions(db, a, query)),
    );
  } catch (error) {
    return failure(error, request);
  }
}

const inFlight = new Set();

export async function POST(request) {
  try {
    const origin = request.headers.get("origin");
    check(
      !origin ||
        origin ===
          new URL(request.url).protocol + "//" + request.headers.get("host"),
      "請從工作區送出操作。",
      403,
    );
    check(
      request.headers.get("content-type")?.split(";")[0] === "application/json",
      "請使用 JSON。",
      415,
    );
    check(
      Number(request.headers.get("content-length")) <= 16384,
      "要求過長。",
      413,
    );
    const raw = await request.text();
    check(raw.length <= 16384, "要求過長。", 413);
    const body = JSON.parse(raw);
    check(
      body && ["preview", "authorize", "ask"].includes(body.action),
      "不明操作。",
      422,
    );
    if (body.action === "preview")
      return reply(
        await scoped(request, (db, a, token) =>
          previewEvidence(db, a, body, token),
        ),
      );

    if (body.action === "authorize")
      return reply(
        await scoped(request, (db, a, token) =>
          authorizeEvidence(db, a, body, token),
        ),
      );

    const approved = (db, a, token) => approvedEvidence(db, a, body, token);
    const preview = await scoped(request, approved);
    check(!inFlight.has(preview.token), "這項要求正在處理中。");
    inFlight.add(preview.token);
    try {
      const result = await askModel(preview, body, { signal: request.signal });
      await scoped(request, approved);
      return reply(result);
    } finally {
      inFlight.delete(preview.token);
    }
  } catch (error) {
    return failure(error, request);
  }
}
