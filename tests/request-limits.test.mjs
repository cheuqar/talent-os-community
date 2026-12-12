import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { setup } from "./support.mjs";
import {
  createRequestLimits,
  requestLimits,
  requestWorkspace,
} from "../lib/request-limits.mjs";
import { Problem } from "../lib/store.mjs";

function simulatedFailure() {
  throw new Problem(401, "帳戶或密碼不正確。");
}

test("a temporary sign-in cooldown precedes password work and success clears prior failures", () => {
  let now = 0;
  const { signIn } = createRequestLimits(() => now);
  let calls = 0;
  const ok = () => ++calls;
  for (const account of ["lead", "future-hire"]) {
    for (let i = 0; i < 5; i++)
      assert.throws(() => signIn("first", account, simulatedFailure), {
        status: 401,
      });
    assert.throws(() => signIn("first", account, ok), { status: 429 });
  }
  assert.equal(calls, 0);
  assert.equal(signIn("second", "lead", ok), 1);
  assert.equal(signIn("first", "colleague", ok), 2);
  now = 60_000;
  assert.equal(signIn("first", "lead", ok), 3);
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < 4; i++)
      assert.throws(() => signIn("first", "lead", simulatedFailure), {
        status: 401,
      });
    signIn("first", "lead", ok);
  }
  assert.equal(calls, 5);
});

test("workspace login capacity replenishes across normal sign-ins and does not depend on the account", () => {
  let now = 0;
  const { signIn } = createRequestLimits(() => now);
  const success = () => "signed in";
  for (let i = 0; i < 20; i++) signIn("a", "staff", success);
  assert.throws(() => signIn("a", "other", success), { status: 429 });
  assert.equal(signIn("b", "other", success), "signed in");
  for (let i = 0; i < 10; i++) {
    now += 500;
    assert.equal(signIn("a", "staff", success), "signed in");
  }
});

test("two independent interviews fit concurrently and starts expire on a rolling clock", () => {
  let now = 0;
  const { startInference } = createRequestLimits(() => now);
  const first = startInference("a", "one");
  const second = startInference("a", "two");
  assert.throws(() => startInference("a", "one"), { status: 409 });
  assert.throws(() => startInference("a", "three"), { status: 429 });
  startInference("b", "three")();
  first();
  now = 1000;
  for (let i = 0; i < 14; i++) startInference("a", "next")();
  second();
  assert.throws(() => startInference("a", "next"), { status: 429 });
  now = 60_000;
  startInference("a", "new")();
  startInference("a", "new")();
  assert.throws(() => startInference("a", "new"), { status: 429 });
  now += 1000;
  startInference("a", "new")();
});

test("bounded workspace bookkeeping preserves long calls and frees idle entries", () => {
  let now = 0;
  const { startInference } = createRequestLimits(() => now);
  const release = startInference("active", "one");
  for (let i = 1; i < 128; i++) startInference(i, "done")();
  assert.throws(() => startInference("new", "one"), { status: 429 });
  now = 60_000;
  startInference("new", "one")();
  assert.throws(() => startInference("active", "one"), { status: 409 });
  release();
});

test("HTTP controls check sign-in before login, then require fresh approval before inference admission", async (t) => {
  const saved = process.cwd();
  const root = mkdtempSync(path.join(tmpdir(), "talent-http-limits-"));
  const savedEnv = [
    "TALENT_WORKSPACE",
    "TALENT_DEMO_LOCAL_ONLY",
    "OPENAI_API_KEY",
  ].map((key) => [key, process.env[key]]);
  process.chdir(root);
  process.env.TALENT_WORKSPACE = "sample";
  process.env.TALENT_DEMO_LOCAL_ONLY = "0";
  delete process.env.OPENAI_API_KEY;
  t.after(() => {
    process.chdir(saved);
    for (const [key, value] of savedEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(root, { recursive: true, force: true });
  });
  const { db, add } = setup(null);
  const opening = add("fixed", 1, {
    title: "Stock planner",
    brief: "Forecast demand for stores.",
  });
  const key = requestWorkspace(db);
  db.close();
  let tick = 0;
  const limits = createRequestLimits(() => tick);
  t.mock.method(requestLimits, "signIn", limits.signIn);
  t.mock.method(requestLimits, "startInference", limits.startInference);

  // Replace only Next's cookie boundary and the provider call. The routes
  // run real workspace, authorization and approval checks on fictional data.
  const url =
    "data:text/javascript," +
    encodeURIComponent(`
    const jar = new Map();
    export const cookies = () => ({
      get: name => jar.get(name),
      set: (name, value) => jar.set(name, { value })
    });
    export let calls = 0;
    export function askModel() {
      calls++;
      if (calls === 1) throw new Error("Simulated interruption");
      return { rows: [] };
    }
  `);
  const fake = await import(url);
  const hooks = registerHooks({
    resolve(specifier, context, resolve) {
      if (
        (context.parentURL?.endsWith("/api/assistant/route.js") ||
          context.parentURL?.endsWith("/api/workspace/route.js")) &&
        ["next/headers", "../../../lib/assistant-models.mjs"].includes(
          specifier,
        )
      )
        return { url, shortCircuit: true };
      return resolve(specifier, context);
    },
  });
  let workspace, assistant;
  try {
    workspace = await import("../app/api/workspace/route.js");
    assistant = await import("../app/api/assistant/route.js");
  } finally {
    hooks.deregister();
  }
  const post = (api, body) =>
    api.POST(
      new Request("http://localhost/", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
    );
  const account = {
    action: "login",
    user: "lead",
    password: "fictional-password",
  };
  for (let i = 0; i < 5; i++)
    assert.throws(() => limits.signIn(key, "lead", simulatedFailure), {
      status: 401,
    });
  const wait = await post(workspace, account);
  assert.equal(wait.status, 429);
  assert.match((await wait.json()).error, /sign-in attempts/);
  tick += 60_000;
  assert.equal((await post(workspace, account)).status, 200);
  const input = {
    opening,
    people: [],
    question: "What should I ask about demand forecasting?",
    language: "en",
    provider: "openai",
    model: "gpt-5.4-mini",
  };
  const preview = await post(assistant, { ...input, action: "preview" });
  assert.equal(preview.status, 200);
  const body = { ...input, token: (await preview.json()).token, confirm: true };
  const auth = await post(assistant, { ...body, action: "authorize" });
  assert.equal(auth.status, 200);
  const valid = {
    ...body,
    approval: (await auth.json()).approval,
    action: "ask",
  };
  const a = limits.startInference(key, "call A");
  const b = limits.startInference(key, "call B");
  assert.equal((await post(assistant, { ...valid, approval: "" })).status, 409);
  const busy = await post(assistant, valid);
  assert.equal(busy.status, 429);
  assert.match((await busy.json()).error, /AI request limit/);
  assert.equal(fake.calls, 0);
  a();
  assert.equal((await post(assistant, valid)).status, 500);
  assert.equal((await post(assistant, valid)).status, 200);
  assert.equal(fake.calls, 2);
  b();
});
