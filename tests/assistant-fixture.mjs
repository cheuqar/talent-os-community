// A loopback-only vLLM protocol fixture for fictional browser and CLI tests.
// It has no upstream, credentials, persistence or route into a real model.
import { createServer } from "node:http";
import { once } from "node:events";
import { strict as assert } from "node:assert";

function observation(source, zh) {
  if (source.kind === "profile")
    return source.id === "A1"
      ? "此人每月核對六間分店的存貨。"
      : "此人每週核對兩間分店的存貨。";
  if (source.kind === "interview")
    return "The candidate checked three return slips.";
  if (source.kind === "application")
    return "申請紀錄未能核實此人的存貨管理經驗。";
  if (source.text.includes("Stock coordinator"))
    return "Weekly stock counts are required at two stores.";
  return zh
    ? "虛構紀錄未能核實全部職責。"
    : "Fictional evidence leaves the scope unclear.";
}

export async function assistantFixture() {
  let calls = 0;
  const server = createServer(async (req, res) => {
    try {
      assert.equal(req.method, "POST");
      assert.equal(req.url, "/v1/chat/completions");
      assert.equal(req.headers.authorization, undefined);
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw);
      assert.equal(body.model, "Qwen/Qwen4-35B-A3B");
      assert.equal(body.stream, true);
      assert.equal(body.stream_options.include_usage, true);
      assert.equal(body.max_tokens, 4096);
      assert.equal(body.chat_template_kwargs.reasoning_effort, "off");
      assert.equal(body.chat_template_kwargs.preserve_thinking, false);
      assert.equal(body.response_format.type, "json_object");
      assert.deepEqual(
        body.messages.map((m) => m.role),
        ["system", "user"],
      );
      const zh = body.messages[0].content.includes(
        "Hong Kong Traditional Chinese",
      );
      const { subjects, sources } = JSON.parse(body.messages[1].content);
      const rows = subjects.map((subject) => {
        const available = sources.filter((s) => s.id.startsWith(subject));
        const source =
          available.find((s) => s.kind === "interview") || available[0];
        return {
          subject,
          source: source.id,
          quote: source.text.slice(0, 90),
          answer: observation(source, zh),
          question: zh
            ? "請舉例說明實際分工？"
            : "What responsibilities need checking?",
        };
      });
      calls++;
      const event = {
        id: "fictional",
        model: body.model,
        choices: [
          {
            index: 0,
            delta: { role: "assistant", content: JSON.stringify({ rows }) },
            finish_reason: "stop",
          },
        ],
      };
      const usage = {
        id: "fictional",
        model: body.model,
        choices: [],
        usage: { prompt_tokens: 70, completion_tokens: 30, total_tokens: 100 },
      };
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end(
        [event, usage]
          .map((v) => "data: " + JSON.stringify(v) + "\n\n")
          .join("") + "data: [DONE]\n\n",
      );
    } catch {
      res.writeHead(400);
      res.end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    url: "http://127.0.0.1:" + server.address().port + "/v1",
    calls: () => calls,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
