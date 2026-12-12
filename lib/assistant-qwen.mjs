import { createModels, createProvider } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";

export const defaultQwenModel = "Qwen/Qwen4-35B-A3B";

// Accept only literal internal addresses. The one named host, localhost, is
// resolved here so a request never follows a DNS change to a different server.
function internalEndpoint(value) {
  try {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !/^\/v1\/?$/.test(url.pathname)
    )
      return;
    if (url.hostname === "localhost") url.hostname = "127.0.0.1";
    const host = url.hostname;
    if (
      !/^(?:127|10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\./.test(host) &&
      host !== "[::1]" &&
      !/^\[f[cd][0-9a-f]{2}:/.test(host)
    )
      return;
    if (!host.startsWith("[") && !/^\d+\.\d+\.\d+\.\d+$/.test(host)) return;
    return url.origin + "/v1";
  } catch {
    return;
  }
}

// The browser can request only the advertised model ID. Endpoints, keys and
// model aliases are operator choices, never accepted from the request body.
export function qwenSettings(env) {
  const baseUrl = internalEndpoint(env.QWEN_BASE_URL);
  const model = env.QWEN_MODEL?.trim() || defaultQwenModel;
  const apiKey = env.QWEN_API_KEY?.trim() || "";
  if (
    !baseUrl ||
    !/^[a-z0-9][a-z0-9._-]{0,95}(?:\/[a-z0-9][a-z0-9._-]{0,95})?$/i.test(
      model,
    ) ||
    /[^\x21-\x7e]/.test(apiKey)
  )
    return;
  return { baseUrl, model, apiKey };
}

export function qwenClient(
  { baseUrl, model, apiKey },
  transport = globalThis.fetch,
) {
  const catalog = createModels();
  // Pi's OpenAI adapter requires a non-empty SDK credential even for a
  // keyless server. Its placeholder never enters the outbound request.
  const sdkKey = apiKey || "keyless-local-vllm";
  catalog.setProvider(
    createProvider({
      id: "qwen",
      name: "Qwen",
      auth: {
        apiKey: {
          name: "Qwen",
          resolve: async () => ({ auth: { apiKey: sdkKey } }),
        },
      },
      models: [
        {
          provider: "qwen",
          id: model,
          name: model,
          api: "openai-completions",
          baseUrl,
          reasoning: false,
          input: ["text"],
          cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
          contextWindow: 32768,
          maxTokens: 4096,
          compat: {
            supportsStore: false,
            supportsDeveloperRole: false,
            supportsReasoningEffort: false,
            maxTokensField: "max_tokens",
          },
        },
      ],
      api: openAICompletionsApi(),
    }),
  );
  return {
    catalog,
    options: {
      apiKey: sdkKey,
      temperature: 0,
      samplingParams: {
        chat_template_kwargs: {
          reasoning_effort: "off",
          preserve_thinking: false,
        },
        response_format: { type: "json_object" },
      },
      fetch: async (url, request) => {
        if (
          String(url) !== baseUrl + "/chat/completions" ||
          request.method !== "POST"
        )
          throw new Error("Invalid Qwen request");
        // Avoid inheriting unrelated OpenAI account headers, and refuse
        // redirects before any evidence or credentials reach another host.
        const headers = new Headers({
          "content-type": "application/json",
          accept: "text/event-stream",
        });
        if (apiKey) headers.set("authorization", "Bearer " + apiKey);
        return transport(url, { ...request, headers, redirect: "error" });
      },
    },
  };
}
