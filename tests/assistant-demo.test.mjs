import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { setup } from "./support.mjs";
import { connect, addUser } from "../lib/store.mjs";
import { seedDemo } from "../lib/fixture.mjs";
import { demoLocalOnly } from "../lib/assistant-demo.mjs";
import { askModel } from "../lib/assistant-models.mjs";
import {
  assistantOptions,
  previewEvidence,
  authorizeEvidence,
  approvedEvidence,
} from "../lib/assistant.mjs";

function fictionalEnvironment(t) {
  for (const [key, value] of Object.entries({
    TALENT_DEMO_CLOUD: undefined,
    TALENT_DEMO_LOCAL_ONLY: undefined,
    OPENAI_API_KEY: "fictional-openai",
    OPENCODE_API_KEY: "fictional-go",
    QWEN_BASE_URL: "http://127.0.0.1:8000/v1",
    QWEN_MODEL: "Qwen/Qwen4-35B-A3B",
    QWEN_API_KEY: "fictional-qwen",
    TALENT_BEDROCK_REGION: "ap-east-1",
    TALENT_BEDROCK_MODEL_ID: "fixture.demo-v1:0",
  })) {
    const original = process.env[key];
    const put = (v) => {
      if (v === undefined) delete process.env[key];
      else process.env[key] = v;
    };
    put(value);
    t.after(() => put(original));
  }
}

const session = "example-session";
function evidence(db, opening) {
  const input = {
    opening,
    people: [],
    question: "",
    provider: "openai",
    model: "gpt-5.4-mini",
  };
  const preview = previewEvidence(db, "lead", input, session);
  return { preview, body: { ...input, confirm: true, token: preview.token } };
}

function checkBlocked(db, opening) {
  const menu = assistantOptions(db, "lead");
  assert.ok(menu.providers.every((p) => p.demoLocalOnly && !p.configured));
  assert.doesNotMatch(JSON.stringify(menu.providers), /bedrock|fixture\.demo/i);
  assert.equal(assistantOptions(db, "lead", { opening }).canSend, false);
  const { preview, body } = evidence(db, opening);
  assert.equal(preview.demoLocalOnly, true);
  assert.equal(preview.canSend, false);
  assert.equal(preview.sources[0].id, "J1");
  assert.throws(() => authorizeEvidence(db, "lead", body, session), {
    status: 403,
  });
  assert.throws(
    () =>
      approvedEvidence(db, "lead", { ...body, approval: "forged" }, session),
    { status: 403 },
  );
  return { preview, body };
}

function checkAllowed(db, opening) {
  const menu = assistantOptions(db, "lead");
  assert.ok(menu.providers.every((p) => !p.demoLocalOnly && p.configured));
  assert.equal(menu.providers.at(-1).id, "bedrock");
  assert.equal(assistantOptions(db, "lead", { opening }).canSend, true);
  const { preview, body } = evidence(db, opening);
  const approved = { ...body, ...authorizeEvidence(db, "lead", body, session) };
  assert.equal(
    approvedEvidence(db, "lead", approved, session).token,
    preview.token,
  );
  return approved;
}

test("CLI demo seed survives reopening under a different process without launcher flags", async (t) => {
  fictionalEnvironment(t);
  const cwd = mkdtempSync(join(tmpdir(), "assistant-seed-"));
  let db;
  t.after(() => {
    try {
      db?.close();
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  });
  const workspace = "ordinary-test-name";
  execFileSync(
    process.execPath,
    [
      fileURLToPath(new URL("../scripts/workspace.mjs", import.meta.url)),
      "demo",
    ],
    { cwd, env: { TALENT_WORKSPACE: workspace } },
  );
  db = connect(join(cwd, "data", workspace, "portfolio.sqlite"));
  const opening = db
    .prepare("SELECT id FROM openings WHERE ref='NPR-101'")
    .get().id;
  // A marker still protects this isolated sample after the old identifiers change.
  db.prepare("UPDATE openings SET ref='renamed-example' WHERE id=?").run(
    opening,
  );
  const { preview, body } = checkBlocked(db, opening);
  let calls = 0;
  await assert.rejects(
    askModel(preview, body, {
      fetch: async () => {
        calls++;
        throw Error("unexpected request");
      },
    }),
    { status: 403 },
  );
  assert.equal(calls, 0);
  process.env.TALENT_DEMO_LOCAL_ONLY = "0";
  checkBlocked(db, opening);
  process.env.TALENT_DEMO_CLOUD = "1";
  const approved = checkAllowed(db, opening);
  process.env.TALENT_DEMO_LOCAL_ONLY = "1";
  checkBlocked(db, opening);
  assert.throws(() => approvedEvidence(db, "lead", approved, session), {
    status: 403,
  });
});

test("unmarked standard public examples are recognised without creating or altering records", (t) => {
  fictionalEnvironment(t);
  const db = connect(":memory:");
  t.after(() => db.close());
  const { openings } = seedDemo(db);
  // Simulate a pre-marker release entirely in memory.
  db.exec("DROP TABLE community_example; DROP TABLE localized_content;");
  const before = db.prepare("SELECT total_changes() AS n").get().n;
  checkBlocked(db, openings[0]);
  assert.equal(db.prepare("SELECT total_changes() AS n").get().n, before);
  assert.equal(
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE name='community_example'")
      .get(),
    undefined,
  );
  process.env.TALENT_DEMO_CLOUD = "1";
  checkAllowed(db, openings[0]);
});

test("a private fictional workspace with similar IDs keeps operator access and respects the global block", (t) => {
  fictionalEnvironment(t);
  const { db, add, client } = setup();
  t.after(() => db.close());
  addUser(db, "sales", "Test sales", "fictional-password");
  addUser(db, "audit", "Test audit", "fictional-password");
  db.prepare(
    "UPDATE clients SET name='North Pier Retail',ref='NPR' WHERE id=?",
  ).run(client);
  const opening = add("fixed", 1, {
    request: "NPR-26",
    line: "1",
    ref: "NPR-101",
    restricted: true,
    grantCreator: true,
  });
  assert.equal(demoLocalOnly(db), false);
  checkAllowed(db, opening);
  assert.equal(
    db
      .prepare("SELECT 1 FROM sqlite_master WHERE name='community_example'")
      .get(),
    undefined,
  );
  process.env.TALENT_DEMO_LOCAL_ONLY = "1";
  process.env.TALENT_DEMO_CLOUD = "1";
  checkBlocked(db, opening);
});
