import { cookies } from "next/headers";
import {
  connect,
  actor,
  login,
  hash,
  Problem,
  requireThat as check,
} from "../../../lib/store.mjs";
import { user, clientAccess, batchAccess } from "../../../lib/scope.mjs";
import {
  portfolio,
  detail,
  directory,
  catalog,
  candidates,
  work,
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
function failure(e) {
  if (e instanceof Problem) return reply({ error: e.message }, e.status);
  if (e instanceof SyntaxError) return reply({ error: "資料格式無效。" }, 400);
  console.error("Workspace error:", e.code || e.name);
  return reply({ error: "未能儲存或讀取資料。請再試一次。" }, 500);
}
export async function GET(request) {
  const db = connect();
  try {
    const a = actor(db, (await cookies()).get("talent_session")?.value);
    const q = Object.fromEntries(new URL(request.url).searchParams);
    return reply(
      db.transaction(() => {
        switch (q.view) {
          case "me":
            return user(db, a);
          case "directory":
            return directory(db, a, q);
          case "management":
            return catalog(db, a);
          case "client":
            check(clientAccess(db, a, q.id), "沒有此項操作權限。", 403);
            return {
              ...db.prepare("SELECT * FROM clients WHERE id=?").get(q.id),
              canWrite: !!clientAccess(db, a, q.id, true),
            };
          case "batch": {
            check(batchAccess(db, a, q.id), "沒有此項操作權限。", 403);
            const { client, ...b } = db
              .prepare("SELECT * FROM batches WHERE id=?")
              .get(q.id);
            const parent = clientAccess(db, a, client)
              ? db.prepare("SELECT id,name FROM clients WHERE id=?").get(client)
              : null;
            return {
              ...b,
              client: parent?.id,
              parent,
              canWrite: !!batchAccess(db, a, q.id, true),
            };
          }
          case "options":
            return options(db, a, q);
          case "opening":
            return detail(db, a, q.id);
          case "people":
            return candidates(db, a);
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
      })(),
    );
  } catch (e) {
    return failure(e);
  } finally {
    db.close();
  }
}
export async function POST(request) {
  const db = connect();
  try {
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
    const body = await request.json();
    check(
      body && typeof body === "object" && !Array.isArray(body),
      "資料格式無效。",
      422,
    );
    const jar = await cookies();
    if (body.action === "login") {
      check(
        typeof body.user === "string" &&
          typeof body.password === "string" &&
          body.password.length <= 1024,
        "帳戶或密碼不正確。",
        401,
      );
      const token = login(db, body.user, body.password);
      jar.set("talent_session", token, {
        httpOnly: true,
        sameSite: "strict",
        secure: new URL(request.url).protocol === "https:",
        path: "/",
        maxAge: 43200,
      });
      return reply({ ok: true });
    }
    const token = jar.get("talent_session")?.value,
      a = actor(db, token);
    if (body.action === "logout") {
      db.prepare("DELETE FROM sessions WHERE token=?").run(hash(token));
      jar.delete("talent_session");
      return reply({ ok: true });
    }
    if (body.action === "intake" || body.action === "preview") {
      check(clientAccess(db, a, body.client, true), "沒有此項操作權限。", 403);
      const run = () =>
        intakeLines(db, a, body.client, body.request, body.lines);
      if (body.action === "intake") return reply(run());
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
      return reply(result);
    }
    check(body.action === "command", "不明操作。", 422);
    return reply(command(db, a, body));
  } catch (e) {
    return failure(e);
  } finally {
    db.close();
  }
}
