// Runs as the application UID inside the network-disabled maintenance container.
// Passwords travel over stdin, never argv, Docker environment, logs or user data.
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import Database from "better-sqlite3";
import { organizations } from "../../lib/organizations.mjs";
import { withdrawInterview } from "../../lib/interviews.mjs";
import { grant } from "../../lib/scope.mjs";
import { addUser, connect, hash, login, prepareRestoredWorkspace } from "../../lib/store.mjs";

const workspace = "agency";
const valid = /^[a-zA-Z0-9_-]+$/;
const directory = (name) => "data/" + name;
const file = (name) => directory(name) + "/portfolio.sqlite";
const stat = (path) => lstatSync(path, { throwIfNoEntry: false });

function check(ok) {
  if (!ok) throw new Error("Invalid workspace or operation");
}

function independentFile(path) {
  const entry = stat(path);
  check(entry?.isFile() && entry.nlink === 1 && entry.size > 0);
}

// Also clear saved sessions in dormant organizations before a copied volume
// can be used. A missing registered database must never become a blank one.
function checkVolume(restore) {
  check(stat(directory(workspace))?.isDirectory());
  const registry = directory(workspace) + "/organizations.json";
  if (stat(registry)) independentFile(registry);
  const names = new Set([workspace, ...organizations().map((p) => p.workspace)]);
  for (const item of readdirSync("data", { withFileTypes: true })) {
    check(item.isDirectory() && valid.test(item.name));
    names.add(item.name);
  }
  for (const name of names) {
    check(stat(directory(name))?.isDirectory());
    independentFile(file(name));
    if (restore) prepareRestoredWorkspace(name);
    const db = new Database(file(name), { readonly: true, fileMustExist: true });
    try {
      check(db.prepare("SELECT 1 FROM users WHERE enabled=1 AND admin=1 LIMIT 1").get());
    } finally {
      db.close();
    }
  }
  return names;
}

// Keep the web server and all provider connections off during reconciliation.
// Require a live manager credential and the normal opening grant for consent.
function reconcile([name, action, principal, ...args]) {
  check(checkVolume(false).has(name));
  const db = connect(file(name));
  try {
    const result = db
      .transaction(() => {
        check(db.prepare("SELECT 1 FROM users WHERE id=? AND enabled=1").get(principal));
        if (action === "disable" && !args.length) {
          db.prepare("UPDATE users SET enabled=0 WHERE id=?").run(principal);
          db.prepare("DELETE FROM sessions WHERE actor=?").run(principal);
          check(db.prepare("SELECT 1 FROM users WHERE enabled=1 AND admin=1 LIMIT 1").get());
          return;
        }
        if (action === "withdraw" && args.length === 2) {
          const [id, version] = args;
          check(/^[0-9]+$/.test(version));
          const token = login(db, principal, readFileSync(0, "utf8"));
          const { receipt } = withdrawInterview(db, principal, {
            id,
            version: Number(version),
            confirm: true,
            reason: "Reapplied a documented withdrawal during offline restore review.",
          });
          db.prepare("DELETE FROM sessions WHERE token=?").run(hash(token));
          return receipt;
        }
        check(
          (action === "grant" && args.length === 3) || (action === "revoke" && args.length === 2),
        );
        const [kind, target, level] = args;
        const tables = { client: "clients", batch: "batches", opening: "openings" };
        check(Object.hasOwn(tables, kind));
        check(db.prepare("SELECT 1 FROM " + tables[kind] + " WHERE id=?").get(target));
        grant(db, principal, kind, target, level ?? null);
      })
      .immediate();
    if (result) console.log(result);
  } finally {
    db.close();
  }
}

// An interrupted first launch may already have committed the manager. Verify
// that exact account without changing its password or retaining a new session.
function resumeInitial() {
  checkVolume(false);
  const password = readFileSync(0, "utf8");
  const db = new Database(file(workspace), { fileMustExist: true });
  try {
    db.transaction(() => {
      check(db.prepare("SELECT 1 FROM users WHERE id='manager' AND enabled=1 AND admin=1").get());
      const token = login(db, "manager", password);
      check(db.prepare("DELETE FROM sessions WHERE token=?").run(hash(token)).changes === 1);
    }).immediate();
  } finally {
    db.close();
  }
}

function account(first, args) {
  const [id, display, flag] = first ? ["manager", "Recruitment manager", "--admin"] : args;
  check(first || args.length === 2 || (args.length === 3 && flag === "--admin"));
  check(
    typeof id === "string" &&
      valid.test(id) &&
      id.length <= 100 &&
      display?.trim() &&
      display.length <= 200,
  );
  const password = readFileSync(0, "utf8");
  check(password.trim().length >= 16 && password.length <= 256 && !/[\0\r\n]/.test(password));
  if (first) {
    check(!readdirSync("data").length);
  } else {
    checkVolume(false);
  }
  const db = connect();
  try {
    addUser(db, id, display.trim(), password, flag === "--admin");
  } finally {
    db.close();
  }
}

try {
  const [command, ...args] = process.argv.slice(2);
  check(process.env.TALENT_WORKSPACE === workspace);
  if (command === "initial" && !args.length) account(true, args);
  else if (command === "resume-initial" && !args.length) resumeInitial();
  else if (command === "user") account(false, args);
  else if (command === "reconcile") reconcile(args);
  else if (command === "prepare-restore" && !args.length) checkVolume(true);
  else if (command === "check" && !args.length) checkVolume(false);
  else check(false);
} catch {
  console.error("Workspace check or account operation failed. Check the input and data volume.");
  process.exitCode = 1;
}
