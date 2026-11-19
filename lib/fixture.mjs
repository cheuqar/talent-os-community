import { addUser, uid, now, localDay, requireThat as check } from "./store.mjs";
import { grant } from "./scope.mjs";
import { command } from "./commands.mjs";
import { history, project } from "./timeline.mjs";

export const demoPassword = "NorthPier-demo";
export function seedDemo(db) {
  return db
    .transaction(() => {
      check(
        !db.prepare("SELECT 1 FROM users LIMIT 1").get(),
        "工作區已有帳戶。請選擇空白工作區。",
      );
      for (const [id, name] of [
        ["lead", "林晴 · 客戶主管"],
        ["sales", "周澄 · 招聘顧問"],
        ["audit", "何朗 · 唯讀審閱"],
      ])
        addUser(db, id, name, demoPassword, id === "lead");
      const base = Date.now() - 14 * 86400000;
      let tick = 0;
      const clock = () => new Date(base + ++tick * 1000).toISOString();
      const write = (op, target, payload = {}, a = "lead") =>
        command(
          db,
          a,
          {
            id: uid("cmd"),
            op,
            target,
            payload,
            version: db
              .prepare("SELECT version FROM openings WHERE id=?")
              .get(target)?.version,
          },
          { clock },
        );
      const client = write("client", "workspace", {
        name: "North Pier Retail",
        ref: "NPR",
      }).id;
      const batch = write("batch", client, {
        name: "Autumn Expansion",
        ref: "AE-26",
        brief: "秋季擴充零售團隊。各職位由招聘主管獨立審批。",
      }).id;
      grant(db, "sales", "batch", batch, "read");
      grant(db, "audit", "client", client, "read");
      grant(db, "sales", "client", client, "label");
      // Explicit per-opening grants keep the consultant within the sales assignment.
      const openings = [];
      for (const [i, [title, target, filled, reserved]] of [
        ["Store manager", 2, 1, 1],
        ["Sales associate", 8, 3, 2],
        ["Stock coordinator", 2, 0, 0],
        ["Finance Manager", 1, 0, 0],
      ].entries()) {
        const o = write("intake", client, {
          request: "NPR-26",
          line: String(i + 1),
          ref: "NPR-10" + (i + 1),
          title,
          target,
          mode: "fixed",
          owner: "lead",
          restricted: true,
          grantCreator: true,
          batch: i < 3 ? batch : null,
          nextAction: [
            "跟進入職安排",
            "確認下輪招聘人數",
            "審閱職位要求",
            "整理候選人名單",
          ][i],
        }).id;
        openings.push(o);
        grant(db, "audit", "opening", o, "read");
        if (i === 1) grant(db, "sales", "opening", o, "manage");
        for (let j = 0; j < filled + reserved; j++) {
          write("application", o, {
            name: "示範人選 " + (i + 1) + "-" + (j + 1),
          });
          const cycle = Object.keys(project(history(db, o)).cycles).at(-1);
          write("issue", o, {
            cycle,
            expires: localDay(
              new Date(Date.now() + 60 * 86400000).toISOString(),
            ),
            planned: localDay(now()),
          });
          const offer = Object.keys(project(history(db, o)).offers).at(-1);
          write("accept", o, { offer });
          if (j < filled)
            write("confirm", o, {
              placement: Object.keys(project(history(db, o)).placements).at(-1),
            });
        }
      }
      return { client, batch, openings };
    })
    .immediate();
}
