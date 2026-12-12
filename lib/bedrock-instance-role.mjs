import http from "node:http";

const roles = "/latest/meta-data/iam/security-credentials/";
const visible = (s) => typeof s === "string" && /^[\x21-\x7e]+$/.test(s);

async function readMetadata(response) {
  if (response.statusCode !== 200) {
    response.destroy();
    throw new Error("Instance metadata unavailable");
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response) {
    size += chunk.length;
    if (size > 16_384) throw new Error("Invalid instance metadata");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

// No proxy, redirect, shared profile, endpoint override or IMDSv1 fallback.
// The metadata token is used only for these two reads on the local instance.
function metadata(path, signal, token) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const request = http.request(
      {
        hostname: "169.254.169.254",
        path,
        agent: false,
        signal,
        method: token ? "GET" : "PUT",
        headers: token
          ? { "x-aws-ec2-metadata-token": token }
          : { "x-aws-ec2-metadata-token-ttl-seconds": "60" },
      },
      (response) => resolve(readMetadata(response)),
    );
    request.on("error", reject);
    request.end();
  });
}

export async function instanceRoleCredentials(parentSignal) {
  const disabled = process.env.AWS_EC2_METADATA_DISABLED;
  if (disabled && disabled !== "false")
    throw new Error("Instance metadata disabled");
  const signal = AbortSignal.any([parentSignal, AbortSignal.timeout(3000)]);
  const token = await metadata("/latest/api/token", signal);
  if (!visible(token)) throw new Error("Invalid metadata session");
  const role = (await metadata(roles, signal, token)).trim();
  if (!/^(?!\.{1,2}$)[\w+=,.@-]{1,64}$/.test(role))
    throw new Error("Invalid instance role");
  const data = JSON.parse(
    await metadata(roles + encodeURIComponent(role), signal, token),
  );
  const expiration = new Date(data.Expiration);
  if (
    data.Code !== "Success" ||
    data.Type !== "AWS-HMAC" ||
    !visible(data.AccessKeyId) ||
    !/^[A-Z0-9]{16,128}$/.test(data.AccessKeyId) ||
    !visible(data.SecretAccessKey) ||
    !visible(data.Token) ||
    typeof data.Expiration !== "string" ||
    !(expiration.getTime() > Date.now() + 90_000)
  )
    throw new Error("Invalid instance role credentials");
  return {
    accessKeyId: data.AccessKeyId,
    secretAccessKey: data.SecretAccessKey,
    sessionToken: data.Token,
    expiration,
  };
}
