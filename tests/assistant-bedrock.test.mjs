import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import http from "node:http";
import { Readable } from "node:stream";
import test from "node:test";
import { BedrockRuntimeClient } from "@aws-sdk/client-bedrock-runtime";
import { setup } from "./support.mjs";
import { grant } from "../lib/scope.mjs";
import { importInterview } from "../lib/interviews.mjs";
import {
  approvedEvidence,
  authorizeEvidence,
  previewEvidence,
} from "../lib/assistant.mjs";
import { askModel, providerOptions } from "../lib/assistant-models.mjs";

const region = "ap-east-1";
const model = "fixture.test-model-v1:0";
const arn = `arn:aws:bedrock:${region}::foundation-model/${model}`;
const env = {
  TALENT_BEDROCK_REGION: region,
  TALENT_BEDROCK_MODEL_ID: arn,
  TALENT_DEMO_LOCAL_ONLY: "0",
  QWEN_BASE_URL: "http://127.0.0.1:8099/v1",
  QWEN_API_KEY: "unrelated-qwen",
  OPENAI_API_KEY: "unrelated-openai",
};
const selection = { provider: "bedrock", model, region };
const preview = {
  language: "en",
  question: "What should we clarify?",
  subjects: [{ id: "J", name: "Private job title" }],
  sources: [{ id: "J1", kind: "opening", text: "Check stock every Friday." }],
};
const row = {
  subject: "J",
  source: "J1",
  quote: preview.sources[0].text,
  answer: "The brief specifies weekly stock checks.",
  question: "Who checks the stock records?",
};

function configure(t, values) {
  for (const [name, value] of Object.entries(values)) {
    const original = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (original === undefined) delete process.env[name];
      else process.env[name] = original;
    });
  }
}

function completion(answer = row) {
  const text = JSON.stringify({ rows: [answer] });
  return [
    { messageStart: { role: "assistant" } },
    ...[text.slice(0, 5), text.slice(5)].map((text) => ({
      contentBlockDelta: { contentBlockIndex: 0, delta: { text } },
    })),
    { contentBlockStop: { contentBlockIndex: 0 } },
    { messageStop: { stopReason: "end_turn" } },
    {
      metadata: {
        usage: { inputTokens: 72, outputTokens: 28, totalTokens: 100 },
      },
    },
  ];
}

// Keep the real AWS request serializer, signer, retry middleware and response
// decoder. Replace EC2 metadata and the Bedrock HTTP transport in memory.
function fixture(t) {
  configure(t, { AWS_EC2_METADATA_DISABLED: "false" });
  const calls = [];
  const state = {
    calls,
    events: completion(),
    status: 200,
    metadata: [],
    token: "simulated-imdsv2-token",
    role: "fictional-ec2-role",
    credentials: {
      Code: "Success",
      Type: "AWS-HMAC",
      AccessKeyId: "FICTIONALTESTID12345",
      SecretAccessKey: "fictional-secret",
      Token: "fictional-session",
      Expiration: new Date(Date.now() + 3_600_000).toISOString(),
    },
  };
  t.mock.method(http, "request", (options, callback) => {
    const request = new EventEmitter();
    request.end = () => {
      state.metadata.push(options);
      const body =
        options.method === "PUT"
          ? state.token
          : options.path.endsWith("/")
            ? state.role
            : JSON.stringify(state.credentials);
      const response = Readable.from([Buffer.from(body)]);
      response.statusCode = state.metadataStatus ?? 200;
      callback(response);
    };
    return request;
  });
  const send = BedrockRuntimeClient.prototype.send;
  t.mock.method(
    BedrockRuntimeClient.prototype,
    "send",
    function (cmd, options) {
      this.config.requestHandler = {
        handle: async (request, { abortSignal }) => {
          calls.push({ request, abortSignal });
          if (state.status !== 200)
            return {
              response: {
                statusCode: state.status,
                headers: {
                  "content-type": "application/json",
                  location: "https://redirect.invalid/",
                },
                body: Readable.from([
                  Buffer.from('{"message":"private-error"}'),
                ]),
              },
            };
          const body = this.config.eventStreamMarshaller.serialize(
            state.events,
            (event) => {
              const [[name, data]] = Object.entries(event);
              return {
                headers: {
                  ":event-type": { type: "string", value: name },
                  ":message-type": { type: "string", value: "event" },
                  ":content-type": {
                    type: "string",
                    value: "application/json",
                  },
                },
                body: Buffer.from(JSON.stringify(data)),
              };
            },
          );
          return {
            response: {
              statusCode: 200,
              headers: { "content-type": "application/vnd.amazon.eventstream" },
              body,
            },
          };
        },
      };
      return send.call(this, cmd, options);
    },
  );
  state.other = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("No fallback allowed");
  });
  return state;
}

test("Bedrock is opt-in, accepts only direct regional targets and hides the ARN", async (t) => {
  const { calls, metadata } = fixture(t);
  const defaults = providerOptions({});
  assert.deepEqual(
    defaults.map((p) => p.id),
    ["openai", "opencode-go", "qwen"],
  );
  const menu = providerOptions(env);
  assert.deepEqual(menu.at(-1), {
    id: "bedrock",
    label: "Amazon Bedrock",
    region,
    models: [model],
    configured: true,
    demoLocalOnly: false,
  });
  assert.deepEqual(
    providerOptions({ ...env, TALENT_BEDROCK_MODEL_ID: model }),
    menu,
  );
  assert.doesNotMatch(JSON.stringify(menu), /arn:|amazonaws|unrelated-|127\.0/);
  for (const values of [
    {},
    { TALENT_BEDROCK_MODEL_ID: model, AWS_REGION: region },
    { ...env, TALENT_BEDROCK_REGION: "us-east-1" },
    {
      ...env,
      TALENT_BEDROCK_REGION: "ap-east-1.example.invalid",
      TALENT_BEDROCK_MODEL_ID: model,
    },
    ...[
      "",
      "Qwen/Qwen4-35B-A3B",
      "https://model.invalid/",
      "global." + model,
      "us." + model,
      "fixture.*",
      model + "?test",
      arn + "/other",
      arn.replace("::", ":123456789012:"),
      arn.replace("foundation-model", "inference-profile"),
      arn.replace("foundation-model", "imported-model"),
    ].map((TALENT_BEDROCK_MODEL_ID) => ({ ...env, TALENT_BEDROCK_MODEL_ID })),
  ]) {
    assert.equal(providerOptions(values).length, defaults.length);
    await assert.rejects(askModel(preview, selection, { env: values }), {
      status: 503,
    });
  }
  assert.equal(providerOptions(env, true).length, defaults.length);
  for (const [changes, status] of [
    [{ region: "us-west-2" }, 409],
    [{ region: undefined }, 409],
    [{ model: arn }, 422],
    [{ model: "another.model" }, 422],
  ])
    await assert.rejects(
      askModel(preview, { ...selection, ...changes }, { env }),
      { status },
    );
  await assert.rejects(
    askModel(preview, selection, {
      env: { ...env, TALENT_DEMO_LOCAL_ONLY: "1" },
    }),
    { status: 403 },
  );
  assert.equal(calls.length, 0);
  assert.equal(metadata.length, 0);
});

test("Bedrock approval binds the model, region, session, role and reviewed interview", async (t) => {
  const runtime = fixture(t);
  configure(t, {
    ...env,
    AWS_REGION: "us-west-2",
    AWS_ENDPOINT_URL: "https://misconfigured.invalid/",
    AWS_ENDPOINT_URL_BEDROCK_RUNTIME: "https://misconfigured.invalid/",
    AWS_MAX_ATTEMPTS: "8",
    AWS_BEARER_TOKEN_BEDROCK: "unrelated-bearer",
    AWS_AUTH_SCHEME_PREFERENCE: "httpBearerAuth",
    AWS_ACCESS_KEY_ID: "unrelated-id",
    AWS_SECRET_ACCESS_KEY: "unrelated-secret",
    AWS_SESSION_TOKEN: "unrelated-session",
    AWS_EC2_METADATA_SERVICE_ENDPOINT: "https://misconfigured.invalid/",
    AWS_CONTAINER_CREDENTIALS_FULL_URI: "https://misconfigured.invalid/",
    HTTP_PROXY: "http://misconfigured.invalid/",
  });
  const { db, add, submit } = setup();
  t.after(() => db.close());
  const opening = add("fixed", 1, { brief: "Review stock records." });
  submit("application", opening, { name: "Fictional Person" });
  const { person } = db.prepare("SELECT person FROM applications").get();
  const bytes = Buffer.alloc(64);
  bytes.write("RIFF");
  bytes.write("WAVE", 8);
  const interview = importInterview(db, "lead", {
    opening,
    person,
    bytes,
    consent: true,
    reviewed: true,
    title: "Private recording",
    segments: [
      { start: 0, end: 4, speaker: "面試官", text: "Private local question." },
      {
        start: 5,
        end: 10,
        speaker: "候選人",
        text: "I checked three stock records.",
      },
    ],
  });
  const binding = "fake-session";
  const input = {
    ...selection,
    opening,
    language: "en",
    people: [{ id: person, interview: { id: interview.id, part: 0 } }],
    question: "What did Fictional Person check?",
    confirm: true,
  };
  const { token } = previewEvidence(db, "lead", input, binding);
  const authorize = (body) => authorizeEvidence(db, "lead", body, binding);
  assert.throws(() => authorize({ ...input, token }), { status: 422 });
  grant(db, "second", "opening", opening, "read");
  const read = {
    ...selection,
    opening,
    people: [],
    question: "",
    confirm: true,
  };
  const reader = previewEvidence(db, "second", read, binding);
  assert.throws(
    () =>
      authorizeEvidence(
        db,
        "second",
        { ...read, token: reader.token },
        binding,
      ),
    { status: 403 },
  );
  const confirmed = { ...input, token, interviewConsent: true };
  const approved = { ...confirmed, ...authorize(confirmed) };
  const dispatch = (changes = {}, session = binding) =>
    approvedEvidence(db, "lead", { ...approved, ...changes }, session);
  const evidence = dispatch();
  assert.throws(() => dispatch({}, "new-session"), { status: 409 });
  assert.throws(() => dispatch({ model: arn }), { status: 422 });
  assert.throws(
    () => dispatch({ provider: "qwen", model: "Qwen/Qwen4-35B-A3B" }),
    { status: 409 },
  );
  assert.equal(runtime.calls.length, 0);
  assert.equal(runtime.metadata.length, 0);
  const { id: source, text: quote } = evidence.sources.find(
    (s) => s.speaker === "candidate",
  );
  const answer = {
    subject: "A",
    source,
    quote,
    answer: "The candidate described checking three stock records.",
    question: "How did you check the records?",
  };
  runtime.events = completion(answer);
  let usage;
  const result = await askModel(
    evidence,
    {
      ...approved,
      endpoint: "https://browser.invalid/",
      apiKey: "browser-key",
      modelArn: "browser-arn",
      headers: { "x-browser": "browser-header" },
      credentials: { accessKeyId: "browser-id" },
      sources: [{ text: "browser-source" }],
      maxTokens: 100000,
    },
    { onUsage: (u) => (usage = u) },
  );
  assert.deepEqual(result, {
    provider: "bedrock",
    model,
    rows: [
      {
        ...answer,
        question: "Which records, if any, could help verify this part?",
      },
    ],
  });
  assert.equal(usage.totalTokens, 100);
  assert.equal(runtime.calls.length, 1);
  const [{ request, abortSignal }] = runtime.calls;
  assert.ok(abortSignal instanceof AbortSignal);
  assert.equal(request.protocol, "https:");
  assert.equal(request.hostname, "bedrock-runtime.ap-east-1.amazonaws.com");
  assert.equal(request.method, "POST");
  assert.equal(
    request.path,
    "/model/" + encodeURIComponent(arn) + "/converse-stream",
  );
  assert.deepEqual(
    runtime.metadata.map((m) => [m.method, m.path]),
    [
      ["PUT", "/latest/api/token"],
      ["GET", "/latest/meta-data/iam/security-credentials/"],
      ["GET", "/latest/meta-data/iam/security-credentials/fictional-ec2-role"],
    ],
  );
  for (const { hostname, agent, signal, headers, method } of runtime.metadata) {
    assert.equal(hostname, "169.254.169.254");
    assert.equal(agent, false);
    assert.ok(signal instanceof AbortSignal);
    if (method === "GET")
      assert.deepEqual(headers, { "x-aws-ec2-metadata-token": runtime.token });
    else
      assert.deepEqual(headers, {
        "x-aws-ec2-metadata-token-ttl-seconds": "60",
      });
  }
  assert.match(
    request.headers.authorization,
    /^AWS4-HMAC-SHA256 .*FICTIONALTESTID12345\/\d{8}\/ap-east-1\/bedrock\/aws4_request/,
  );
  assert.equal(
    request.headers["x-amz-security-token"],
    runtime.credentials.Token,
  );
  assert.equal(request.headers["amz-sdk-request"], "attempt=1; max=1");
  assert.doesNotMatch(
    JSON.stringify(request.headers),
    /unrelated|browser-|misconfigured|simulated-imdsv2/,
  );
  const body = JSON.parse(new TextDecoder().decode(request.body));
  assert.deepEqual(Object.keys(body).sort(), [
    "inferenceConfig",
    "messages",
    "system",
  ]);
  assert.deepEqual(body.inferenceConfig, { maxTokens: 4096 });
  assert.equal(body.messages.length, 1);
  assert.equal(body.messages[0].role, "user");
  assert.match(
    body.messages[0].content[0].text,
    /I checked three stock records/,
  );
  assert.doesNotMatch(
    JSON.stringify(body),
    /browser-|Private|Fictional Person|fake-session|fictional-|unrelated|arn:|amazonaws|approval|local question/i,
  );
  assert.doesNotMatch(
    JSON.stringify(result),
    /arn:|amazonaws|fictional-|private-|unrelated/i,
  );
  assert.equal(dispatch().token, token);
  process.env.TALENT_BEDROCK_REGION = "us-east-1";
  process.env.TALENT_BEDROCK_MODEL_ID = model;
  assert.throws(() => dispatch(), { status: 409 });
  assert.throws(() => dispatch({ region: "us-east-1" }), { status: 409 });
  process.env.TALENT_BEDROCK_MODEL_ID = "fixture.changed";
  assert.throws(() => dispatch({ region: "us-east-1" }), { status: 422 });
  assert.equal(runtime.calls.length, 1);
  assert.equal(runtime.other.mock.callCount(), 0);
});

test("Bedrock refuses partial results, fabricated citations, redirects and retries", async (t) => {
  const runtime = fixture(t);
  let expected = 0;
  const reject = async () => {
    await assert.rejects(
      askModel(preview, selection, { env }),
      (error) =>
        error.status === 502 &&
        !/private-error|arn:|fictional-|redirect|amazonaws/i.test(
          error.message,
        ),
    );
    assert.equal(runtime.calls.length, ++expected);
  };
  for (const events of [
    completion().slice(0, 4),
    [
      ...completion().slice(0, 4),
      { messageStop: { stopReason: "max_tokens" } },
    ],
    [
      ...completion().slice(0, 4),
      { internalServerException: { message: "private-error" } },
    ],
    completion({ ...row, quote: "Not in the approved record." }),
    completion({ ...row, answer: "Hire this candidate." }),
    completion({ ...row, answer: "It says fictional-secret." }),
  ]) {
    runtime.events = events;
    await reject();
  }
  for (const status of [307, 403, 429, 503]) {
    runtime.status = status;
    await reject();
  }
  await assert.rejects(
    askModel(preview, selection, { env, signal: AbortSignal.abort() }),
    { status: 504 },
  );
  assert.equal(runtime.calls.length, expected);
  assert.equal(runtime.other.mock.callCount(), 0);
});

test("Bedrock stops on unavailable or invalid IMDSv2 and never uses ambient credentials", async (t) => {
  const runtime = fixture(t);
  configure(t, {
    AWS_ACCESS_KEY_ID: "unrelated-id",
    AWS_SECRET_ACCESS_KEY: "unrelated-secret",
    AWS_BEARER_TOKEN_BEDROCK: "unrelated-bearer",
    AWS_EC2_METADATA_V1_DISABLED: "false",
  });
  const reject = async (count) => {
    runtime.metadata.length = 0;
    await assert.rejects(
      askModel(preview, selection, { env }),
      (error) =>
        error.status === 502 &&
        !/metadata|unrelated|fictional|simulated|169\.254/.test(error.message),
    );
    assert.equal(runtime.metadata.length, count);
    assert.equal(runtime.calls.length, 0);
  };
  for (const status of [307, 403, 404, 405]) {
    runtime.metadataStatus = status;
    await reject(1);
  }
  runtime.metadataStatus = 200;
  runtime.token = "";
  await reject(1);
  runtime.token = "fake".repeat(5000);
  await reject(1);
  runtime.token = "valid-token";
  runtime.role = "../unexpected-role";
  await reject(2);
  runtime.role = "test-role";
  runtime.credentials.Expiration = new Date(0).toISOString();
  await reject(3);
  runtime.credentials.Expiration = new Date(Date.now() + 600_000).toISOString();
  runtime.credentials.Token = "";
  await reject(3);
  process.env.AWS_EC2_METADATA_DISABLED = "true";
  await reject(0);
  assert.equal(runtime.other.mock.callCount(), 0);
});
