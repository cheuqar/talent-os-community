import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer } from "node:net";
import { rm } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { connect } from "../lib/store.mjs";
import { seedDemo } from "../lib/fixture.mjs";
import { assistantFixture } from "../tests/assistant-fixture.mjs";
const workspace = "check-" + randomUUID();
process.env.TALENT_WORKSPACE = workspace;
const db = connect();
seedDemo(db);
db.close();
const probe = createServer();
probe.listen(0, "127.0.0.1");
await once(probe, "listening");
const { port } = probe.address();
await new Promise((resolve) => probe.close(resolve));
const base = "http://127.0.0.1:" + port;
const qwen = await assistantFixture();
const isolatedEnvironment = {
  ...process.env,
  TALENT_DEMO_CLOUD: "1",
  TALENT_DEMO_LOCAL_ONLY: "0",
  OPENAI_API_KEY: "",
  OPENCODE_API_KEY: "",
  NEXT_TELEMETRY_DISABLED: "1",
  QWEN_BASE_URL: qwen.url,
  QWEN_MODEL: "",
  QWEN_API_KEY: "",
  TALENT_BEDROCK_REGION: "",
  TALENT_BEDROCK_MODEL_ID: "",
};
const server = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "start",
    "-H",
    "127.0.0.1",
    "-p",
    String(port),
  ],
  { stdio: "inherit", env: isolatedEnvironment },
);
const stopped = once(server, "exit");
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) break;
    try {
      if ((await fetch(base + "/api/workspace?view=me")).status === 401) {
        ready = true;
        break;
      }
    } catch {}
    await wait(200);
  }
  if (!ready)
    throw Error(
      "Build the app with npm run build before running browser checks.",
    );
  const runner = spawn(
    process.execPath,
    [
      "node_modules/@playwright/test/cli.js",
      "test",
      "-c",
      "tests/playwright.config.mjs",
    ],
    {
      stdio: "inherit",
      env: {
        ...isolatedEnvironment,
        TALENT_TEST_URL: base,
        TALENT_TEST_WORKSPACE: workspace,
      },
    },
  );
  const [code] = await once(runner, "exit");
  process.exitCode = code ?? 1;
} finally {
  if (server.exitCode === null) server.kill("SIGTERM");
  await stopped;
  await qwen.close();
  await rm("data/" + workspace, { recursive: true, force: true });
}
