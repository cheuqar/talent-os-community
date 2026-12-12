import { spawn } from "node:child_process";
import { once } from "node:events";
import { connect } from "../lib/store.mjs";
import { installDemoInterview, seedDemo } from "../lib/fixture.mjs";

// Keep the one-command tour independent of any selected operator workspace.
process.env.TALENT_WORKSPACE = "community-demo";
if (process.env.TALENT_DEMO_LOCAL_ONLY !== "1")
  process.env.TALENT_DEMO_LOCAL_ONLY = process.env.TALENT_DEMO_CLOUD === "1" ? "0" : "1";
const db = connect();
try {
  if (!db.prepare("SELECT 1 FROM users LIMIT 1").get()) seedDemo(db);
  else installDemoInterview(db);
} finally {
  db.close();
}
const port = Number(process.env.PORT || 4387);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw Error("PORT must be between 1 and 65535.");
console.log(
  `North Pier workspace · http://127.0.0.1:${port} · lead / NorthPier-demo`,
);
const server = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "dev",
    "--hostname",
    "127.0.0.1",
    "--port",
    String(port),
  ],
  { stdio: "inherit" },
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => server.kill(signal));
const [code, signal] = await once(server, "exit");
process.exitCode =
  code ?? (signal === "SIGTERM" || signal === "SIGINT" ? 0 : 1);
