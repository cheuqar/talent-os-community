import test from "node:test";
import assert from "node:assert/strict";
import { boundedBody } from "../lib/request-body.mjs";

function textRequest(chunks, headers = {}) {
  const encoder = new TextEncoder();
  return new Request("https://example.invalid/", {
    method: "POST",
    headers,
    duplex: "half",
    body: new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
  });
}

test("request limits apply to streamed bytes and preserve valid multibyte JSON", async () => {
  const parts = ['{"q":"', "工作", '"}'];
  const size = Buffer.byteLength(parts.join(""));
  assert.deepEqual(await boundedBody(textRequest(parts), size).json(), { q: "工作" });
  await assert.rejects(boundedBody(textRequest(parts), size - 1).json(), { status: 413 });
  assert.throws(() => boundedBody(textRequest(parts, { "content-length": String(size) }), size - 1), { status: 413 });
});

test("the same byte limit applies before multipart decoding", async () => {
  const form = new FormData();
  form.set("note", "reviewed recording");
  const request = new Request("https://example.invalid/", { method: "POST", body: form });
  await assert.rejects(boundedBody(request.clone(), 8).formData(), { status: 413 });
  assert.equal((await boundedBody(request, 4096).formData()).get("note"), "reviewed recording");
});
