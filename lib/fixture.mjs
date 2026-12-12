import { readFileSync } from "node:fs";
import { markPublicExample } from "./assistant-demo.mjs";
import { importDocument } from "./documents.mjs";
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
      markPublicExample(db);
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
      const names = [
        ["Morgan Lau", "Casey Yan"],
        ["Avery Tong", "Kai Cheng", "Reese Yau", "Jules Fan", "Robin Chui"],
      ];
      const sampleFile = (name) =>
        readFileSync(
          new URL("../fixtures/north-pier/" + name, import.meta.url),
        );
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
          brief: [
            "帶領新店前線團隊，負責編更、訓練及開幕準備。需具備團隊管理經驗，能以粵語及英語溝通。",
            "負責門市顧客服務、產品介紹及交更安排。面試時了解處理顧客查詢及與同事協作的實例。",
            "負責分店收貨、盤點及補貨協調。請準備處理庫存差異的實例。",
            "負責月結、分店財務分析及內部控制。需具備財務團隊管理經驗。",
          ][i],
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
          const name = names[i][j];
          write("application", o, { name });
          if (i === 0 && j === 0) {
            const { person } = db
              .prepare(
                "SELECT a.person FROM applications a JOIN people p ON p.id=a.person WHERE a.opening=? AND p.name=?",
              )
              .get(o, name);
            db.prepare("INSERT INTO pool_profiles VALUES(?,?,?,?)").run(
              person,
              "lead",
              "零售營運主管",
              "八年零售經驗，曾培訓十四人團隊及參與兩間新店開幕。熟悉更表安排、團隊培訓及存貨管理。",
            );
            db.prepare("INSERT INTO candidate_cvs VALUES(?,?,?)").run(
              person,
              "Morgan Lau - CV.pdf",
              sampleFile("morgan-lau-cv.pdf"),
            );
            importDocument(db, {
              kind: "opening",
              target: o,
              title: "Store Manager · 職位要求",
              filename: "Store Manager - Role Brief.pdf",
              bytes: sampleFile("store-manager-brief.pdf"),
            });
          }
          if (i === 0 && j === 1) {
            const { person } = db
              .prepare(
                "SELECT a.person FROM applications a JOIN people p ON p.id=a.person WHERE a.opening=? AND p.name=?",
              )
              .get(o, name);
            db.prepare("INSERT INTO pool_profiles VALUES(?,?,?,?)").run(
              person,
              "lead",
              "分店培訓主管",
              "六年前線營運及培訓經驗。曾重整交更安排，負責招聘及指導新入職同事。",
            );
          }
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
      const finance = openings[3];
      write("application", finance, { name: "Dana Shan" });
      const cycle = Object.values(project(history(db, finance)).cycles)[0];
      write("issue", finance, {
        cycle: cycle.id,
        expires: localDay(now()),
        planned: localDay(new Date(Date.now() + 21 * 86400000).toISOString()),
        terms:
          "Full-time branch finance lead, reporting to the Head of Finance.",
      });
      db.exec(
        "CREATE TABLE IF NOT EXISTS localized_content(source TEXT NOT NULL, locale TEXT NOT NULL, translation TEXT NOT NULL, PRIMARY KEY(source,locale))",
      );
      const translation = db.prepare(
        "INSERT INTO localized_content VALUES(?,'en',?) ON CONFLICT(source,locale) DO NOTHING",
      );
      for (const [source, english] of Object.entries(
        JSON.parse(sampleFile("translations.json").toString("utf8")),
      ))
        translation.run(source, english);
      return { client, batch, openings };
    })
    .immediate();
}
