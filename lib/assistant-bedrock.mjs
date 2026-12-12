import { instanceRoleCredentials } from "./bedrock-instance-role.mjs";

// Only regional foundation models in the commercial AWS partition. Always
// send the complete ARN so a short ID cannot resolve to an inference profile.
const regionPattern = /^(?:af|ap|ca|eu|il|me|mx|sa|us)-[a-z]+-[1-9][0-9]?$/;
const modelPattern =
  /^(?!(?:us|eu|apac|global|au|jp|ca|in)\.)[a-z0-9][a-z0-9-]{0,62}(?:\.[a-z0-9][a-z0-9-]{0,62})+(?::[0-9]{1,5})?$/;

export function bedrockSettings(env) {
  const region = env.TALENT_BEDROCK_REGION;
  const value = env.TALENT_BEDROCK_MODEL_ID;
  if (
    typeof region !== "string" ||
    !regionPattern.test(region) ||
    typeof value !== "string"
  )
    return;
  const prefix = `arn:aws:bedrock:${region}::foundation-model/`;
  const model = value.startsWith(prefix) ? value.slice(prefix.length) : value;
  if (!modelPattern.test(model) || prefix.length + model.length > 2048) return;
  return {
    region,
    model,
    modelArn: prefix + model,
    baseUrl: `https://bedrock-runtime.${region}.amazonaws.com`,
  };
}

// Pi 1.10's Bedrock adapter does not pass the request retry limit to AWS.
// Pin the runtime endpoint and one signed attempt on this client only.
export async function askBedrock(
  { region, modelArn, baseUrl },
  { systemPrompt, messages },
  { signal, maxTokens },
) {
  const { BedrockRuntimeClient, ConverseStreamCommand } = await import(
    "@aws-sdk/client-bedrock-runtime"
  );
  const credentials = await instanceRoleCredentials(signal);
  signal.throwIfAborted();
  const client = new BedrockRuntimeClient({
    region,
    credentials,
    defaultsMode: "standard",
    endpoint: baseUrl,
    maxAttempts: 1,
    authSchemePreference: ["sigv4"],
    // A missing IAM identity must never fall through to an ambient API key.
    token: async () => {
      throw new Error("Bedrock requires AWS signing credentials");
    },
  });
  try {
    const { stream } = await client.send(
      new ConverseStreamCommand({
        modelId: modelArn,
        system: [{ text: systemPrompt }],
        messages: [{ role: "user", content: [{ text: messages[0].content }] }],
        inferenceConfig: { maxTokens },
      }),
      { abortSignal: signal },
    );
    let text = "";
    let started = false;
    let stopped = false;
    let usage;
    for await (const event of stream) {
      signal.throwIfAborted();
      if (!started && event.messageStart?.role === "assistant") {
        started = true;
      } else if (started && !stopped && event.contentBlockDelta) {
        // Hidden reasoning and other non-text blocks never become answers.
        const delta = event.contentBlockDelta.delta;
        if (typeof delta?.text === "string") text += delta.text;
        else if (!delta?.reasoningContent) return;
      } else if (started && !stopped && event.contentBlockStop) {
        continue;
      } else if (
        started &&
        !stopped &&
        event.messageStop?.stopReason === "end_turn"
      ) {
        stopped = true;
      } else if (stopped && event.metadata) {
        const counts = event.metadata.usage;
        if (counts)
          usage = {
            input: counts.inputTokens,
            output: counts.outputTokens,
            cacheRead: counts.cacheReadInputTokens ?? 0,
            cacheWrite: counts.cacheWriteInputTokens ?? 0,
            totalTokens: counts.totalTokens,
          };
      } else {
        // Includes provider exceptions, truncated answers and tool requests.
        return;
      }
    }
    if (!stopped || !text) return;
    const { accessKeyId, secretAccessKey, sessionToken } = credentials;
    if (
      [accessKeyId, secretAccessKey, sessionToken, modelArn, baseUrl].some(
        (s) => text.includes(s),
      )
    )
      return;
    return { stopReason: "stop", content: [{ type: "text", text }], usage };
  } finally {
    client.destroy();
  }
}
