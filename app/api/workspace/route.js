import { errorText, requestLanguage } from "../../../lib/locale.mjs";
import { localizeRecords } from "../../../lib/localized-content.mjs";
import { talentDirectory, talentProfile } from "../../../lib/talent.mjs";
import { documents } from "../../../lib/documents.mjs";
import { organizationSession } from "../../../lib/organizations.mjs";
import { cookies } from "next/headers";
import { boundedBody } from "../../../lib/request-body.mjs";
import { requestLimits, requestWorkspace } from "../../../lib/request-limits.mjs";
import {
  actor,
  login,
  hash,
  Problem,
  requireThat as check,
} from "../../../lib/store.mjs";
import { user, clientAccess } from "../../../lib/scope.mjs";
import {
  portfolio,
  overview,
  detail,
  directory,
  catalog,
  containerDetail,
  candidates,
  work,
  followup,
  report,
  options,
} from "../../../lib/read.mjs";
import {
  command,
  intakeLines,
  previewContainer,
} from "../../../lib/commands.mjs";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (data, status = 200) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
function failure(e, request) {
  const msg = (text) => errorText(requestLanguage(request), text);
  if (e instanceof Problem) return reply({ error: msg(e.message) }, e.status);
  if (e instanceof SyntaxError)
    return reply({ error: msg("資料格式無效。") }, 400);
  console.error("Workspace error:", e.code || e.name);
  return reply({ error: msg("未能儲存或讀取資料。請再試一次。") }, 500);
}
export async function GET(request) {
  let db, cookie;
  try {
    ({ db, cookie } = organizationSession(
      request.headers.get("x-talent-organization"),
    ));
    const a = actor(db, (await cookies()).get(cookie)?.value);
    const locale = requestLanguage(request);
    const q = Object.fromEntries(new URL(request.url).searchParams);
    const read = () => {
      switch (q.view) {
        case "documents":
          return documents(db, a);
        case "document":
          return documents(db, a, q.id || "-1");
        case "me":
          return user(db, a);
        case "directory":
          return directory(db, a, q);
        case "management":
          return catalog(db, a);
        case "client":
        case "batch":
          return containerDetail(db, a, q.view, q.id);
        case "options":
          return options(db, a, q);
        case "opening":
          return detail(db, a, q.id);
        case "talents":
          return talentDirectory(db, a, q, locale);
        case "talent":
          return talentProfile(db, a, q.id || "");
        case "people":
          return candidates(db, a);
        case "followup":
          return followup(db, a, q.id, q.task);
        case "today":
          return overview(db, a, q);
        case "work":
          return work(db, a);
        case "report":
          return report(db, a, q);
        case "container":
          return previewContainer(db, a, q.id, q.kind || "batch");
        case "list":
          return portfolio(db, a, q);
        default:
          throw new Problem(404, "找不到這個頁面。");
      }
    };
    return reply(db.transaction(() => localizeRecords(db, locale, read()))());
  } catch (e) {
    return failure(e, request);
  } finally {
    db?.close();
  }
}
export async function POST(request) {
  let db, cookie;
  try {
    ({ db, cookie } = organizationSession(
      request.headers.get("x-talent-organization"),
    ));
    const origin = request.headers.get("origin");
    check(
      !origin || new URL(origin).host === request.headers.get("host"),
      "請從工作區送出操作。",
      403,
    );
    check(
      request.headers.get("content-type")?.startsWith("application/json"),
      "請使用 JSON。",
      415,
    );
    // Bulk intake can contain several full job descriptions. A login carries
    // only an account ID and password. Validate a session before granting the
    // larger allowance to a request carrying a cookie.
    const jar = await cookies();
    const token = jar.get(cookie)?.value;
    let signedIn;
    if (token) {
      try {
        signedIn = actor(db, token);
      } catch (error) {
        if (!(error instanceof Problem) || error.status !== 401) throw error;
      }
    }
    const body = await boundedBody(request, signedIn ? 8 * 1024 * 1024 : 16384).json();
    check(
      body && typeof body === "object" && !Array.isArray(body),
      "資料格式無效。",
      422,
    );
    if (body.action === "login") {
      check(
        typeof body.user === "string" &&
          body.user.length <= 1024 &&
          typeof body.password === "string" &&
          body.password.length <= 1024,
        "帳戶或密碼不正確。",
        401,
      );
      const token = requestLimits.signIn(requestWorkspace(db), body.user, () =>
        login(db, body.user, body.password),
      );
      jar.set(cookie, token, {
        httpOnly: true,
        sameSite: "strict",
        secure: new URL(request.url).protocol === "https:",
        path: "/",
        maxAge: 43200,
      });
      return reply({ ok: true });
    }
    // Recheck after reading the body. A session may have expired or logged out.
    const a = actor(db, token);
    if (body.action === "logout") {
      db.prepare("DELETE FROM sessions WHERE token=?").run(hash(token));
      jar.delete(cookie);
      return reply({ ok: true });
    }
    if (body.action === "intake" || body.action === "preview") {
      check(clientAccess(db, a, body.client), "沒有此項操作權限。", 403);
      const run = () =>
        intakeLines(db, a, body.client, body.request, body.lines);
      if (body.action === "intake")
        return reply(localizeRecords(db, requestLanguage(request), run()));
      // Run precisely the same validations, including duplicates across selected lines.
      const stop = {};
      let result;
      try {
        db.transaction(() => {
          result = run().map(({ id, ...line }) => line);
          throw stop;
        }).immediate();
      } catch (e) {
        if (e !== stop) throw e;
      }
      return reply(localizeRecords(db, requestLanguage(request), result));
    }
    check(body.action === "command", "不明操作。", 422);
    return reply(command(db, a, body));
  } catch (e) {
    return failure(e, request);
  } finally {
    db?.close();
  }
}
