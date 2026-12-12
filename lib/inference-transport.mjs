// Each approved request is bound to one provider. Rebuild its headers so the
// SDK cannot attach credentials or account identifiers from another provider.
export function inferenceTransport(endpoint, apiKey, transport = globalThis.fetch, account = {}) {
  return (url, request) => {
    if (String(url) !== endpoint || request?.method !== "POST")
      throw new Error("Unexpected inference endpoint");
    const headers = new Headers({
      "content-type": "application/json",
      accept: "text/event-stream",
    });
    if (apiKey) headers.set("authorization", "Bearer " + apiKey);
    if (account.organization) headers.set("openai-organization", account.organization);
    if (account.project) headers.set("openai-project", account.project);
    return transport(url, { ...request, headers, redirect: "error" });
  };
}
