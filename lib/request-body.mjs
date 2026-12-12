import { Problem } from "./store.mjs";

// Content-Length can be absent. Limit bytes as they arrive, before any parser
// buffers a complete JSON, PDF or multipart body.
export function boundedBody(request, limit, message = "要求過長。") {
  const declared = request.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > limit))
    throw new Problem(413, message);
  let received = 0;
  const body = request.body?.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      received += chunk.byteLength;
      if (received > limit) throw new Problem(413, message);
      controller.enqueue(chunk);
    },
  }));
  return new Response(body, { headers: request.headers });
}
