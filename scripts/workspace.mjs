import { connect, addUser, requireThat as check } from "../lib/store.mjs";
import { grant } from "../lib/scope.mjs";
import { seedDemo } from "../lib/fixture.mjs";
const db = connect();
const [cmd, ...args] = process.argv.slice(2);
try {
  if (cmd === "demo") {
    seedDemo(db);
    console.log(
      "Fictional workspace ready. Sign in as lead, sales or audit with NorthPier-demo.",
    );
  } else if (cmd === "user") {
    const [id, name] = args,
      pw = process.env.TALENT_PASSWORD;
    check(
      id && name && pw?.length >= 12,
      "Set TALENT_PASSWORD (12 or more characters) and supply an account ID and display name.",
    );
    addUser(db, id, name, pw, args.includes("--admin"));
    console.log("Account created.");
  } else if (cmd === "grant" || cmd === "revoke") {
    const [actor, kind, target, level] = args;
    const table = { client: "clients", batch: "batches", opening: "openings" }[
      kind
    ];
    check(
      table && db.prepare("SELECT 1 FROM " + table + " WHERE id=?").get(target),
      "Unknown scope.",
    );
    if (cmd === "grant") {
      check(["read", "manage"].includes(level), "Choose read or manage.");
      grant(db, actor, kind, target, level);
    } else
      db.prepare(
        "DELETE FROM grants WHERE actor=? AND kind=? AND target=?",
      ).run(actor, kind, target);
    console.log("Access updated.");
  } else
    throw new Error(
      "Usage: npm run workspace -- demo | user ID NAME [--admin] | grant ID TYPE TARGET read|manage | revoke ID TYPE TARGET",
    );
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  db.close();
}
