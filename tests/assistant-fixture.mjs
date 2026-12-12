// A loopback-only vLLM protocol fixture for fictional browser and CLI tests.
// It has no upstream, credentials, persistence or route into a real model.
import { createServer } from "node:http";
import { once } from "node:events";
import { strict as assert } from "node:assert";

// In-process Pi protocol responses. No credentials or real transport.
export function stream(provider, text) {
  const events =
    provider === "openai"
      ? [
          {
            type: "response.output_item.done",
            output_index: 0,
            item: {
              id: "msg_01",
              type: "message",
              content: [{ type: "output_text", text }],
            },
          },
          {
            type: "response.completed",
            response: { id: "resp_01", status: "completed", output: [] },
          },
        ]
      : [
          {
            id: "chat_01",
            choices: [
              {
                index: 0,
                delta: { role: "assistant", content: text },
                finish_reason: "stop",
              },
            ],
          },
        ];
  return new Response(
    events.map((event) => "data: " + JSON.stringify(event) + "\n\n").join("") +
      "data: [DONE]\n\n",
    { headers: { "Content-Type": "text/event-stream" } },
  );
}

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

// The local provider fixture should return complete words even at the end of
// a short example. Slicing through an English term is an invalid citation.
function excerpt(text, limit = 90) {
  if (text.length <= limit) return text;
  const at = text.lastIndexOf(" ", limit);
  return text.slice(0, at > 0 ? at : limit).trim();
}

function fixtureRows(body) {
  const prompt = body.messages[0].content;
  const zh = prompt.includes("Hong Kong Traditional Chinese");
  const { subjects, sources } = JSON.parse(body.messages[1].content);
  if (prompt.includes("one row per supplied source")) {
    if (sources.every((s) => Array.isArray(s.questionOptions)))
      return sources.map((s) => ({
        subject: "J",
        source: s.id,
        probe: s.questionOptions[0],
      }));
    const questions = zh
      ? [
          "您希望先確認哪項安排？",
          "您希望我們提供甚麼支援？",
          "您想如何安排下一步？",
        ]
      : [
          "What would you like to clarify first?",
          "What support would help you?",
          "How would you like to proceed?",
        ];
    return sources.map((source, i) => ({
      subject: "J",
      source: source.id,
      part: 1,
      ...(source.questionOptions
        ? { probe: source.questionOptions[0] }
        : { question: questions[i] }),
    }));
  }
  if (prompt.includes('"topic"') && prompt.includes('"focus"')) {
    return sources.slice(0, 3).map((source, i) => {
      const quote = excerpt(source.text);
      return {
        subject: source.id[0],
        source: source.id,
        quote,
        topic: excerpt(quote.split(/[\n\r?？!！。]/u)[0], 36).trim(),
        focus: ["method", "ownership", "outcome"][i],
      };
    });
  }
  return subjects.map((subject) => {
    const available = sources.filter((s) => s.id.startsWith(subject));
    const source =
      available.find((s) => s.kind === "interview") || available[0];
    return {
      subject,
      source: source.id,
      quote: excerpt(source.text),
      answer: observation(source, zh),
      question: zh
        ? "請舉例說明實際分工？"
        : "What responsibilities need checking?",
    };
  });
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
      const rows = fixtureRows(body);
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
