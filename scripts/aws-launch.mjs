import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, constants, copyFileSync, createReadStream, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isIPv4 } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const regionPattern = /^(?:af|ap|ca|eu|il|me|mx|sa|us)-[a-z]+-[1-9][0-9]?$/;
const idPattern = /^sha256:[a-f0-9]{64}$/;
const publicBlockKeys = ["BlockPublicAcls", "IgnorePublicAcls", "BlockPublicPolicy", "RestrictPublicBuckets"];
const help = `Build the committed release and open a private AWS deployment for review.

npm run aws:launch -- --bundle-only NEW_DIRECTORY
npm run aws:launch -- --region REGION --bucket PRIVATE_BUCKET --subnet SUBNET_ID
                      [--stack-name NAME] [--bedrock-model-arn REGIONAL_MODEL_ARN]
                      [--private-gpu-ip RFC1918_IP]

The second form uploads two release objects and prints a CloudFormation console link.
Creating the stack is a separate action in your AWS account. See docs/aws-deploy.md.`;

function requireValue(valid, message) {
  if (!valid) throw new Error(message);
}

function shellFree(command, argv, options = {}) {
  const result = spawnSync(command, argv, { encoding: "utf8", maxBuffer: 4 * 1024 * 1024, ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const code = String(result.stderr || "").match(/An error occurred \(([^)]+)\)/)?.[1];
    const error = new Error(`${command} ${argv[0]} failed${code ? ` (${code})` : ""}.`);
    error.serviceCode = code;
    throw error;
  }
  return result.stdout || "";
}

export function optionsFor(argv) {
  const { values } = parseArgs({ args: argv, options: {
    help: { type: "boolean" }, "bundle-only": { type: "string" }, region: { type: "string" },
    bucket: { type: "string" }, subnet: { type: "string" }, "stack-name": { type: "string" },
    "bedrock-model-arn": { type: "string" }, "private-gpu-ip": { type: "string" },
  } });
  if (values.help) return { help: true };
  if (values["bundle-only"] !== undefined) {
    requireValue(values["bundle-only"].trim() && Object.keys(values).length === 1,
      "Provide a new bundle directory without any AWS options.");
    return { directory: resolve(values["bundle-only"]) };
  }
  const { region, bucket, subnet } = values;
  const stack = values["stack-name"] ?? "TalentOs";
  const model = values["bedrock-model-arn"] ?? "";
  const gpuIp = values["private-gpu-ip"] ?? "";
  requireValue(regionPattern.test(region ?? ""), "Choose a commercial AWS Region.");
  requireValue(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket ?? "") && !bucket.includes("..") && !/^\d+\.\d+\.\d+\.\d+$/.test(bucket),
    "Provide the name of an existing private S3 bucket.");
  requireValue(/^subnet-(?:[a-f0-9]{8}|[a-f0-9]{17})$/.test(subnet ?? ""), "Provide an existing subnet ID.");
  requireValue(/^[A-Za-z][A-Za-z0-9-]{0,127}$/.test(stack), "Invalid CloudFormation stack name.");
  const regionalPrefix = `arn:aws:bedrock:${region}::foundation-model/`;
  const modelId = model.slice(regionalPrefix.length);
  requireValue(!model || (model.length <= 2048 && model.startsWith(regionalPrefix) &&
    /^(?!(?:us|eu|apac|global|au|jp|ca|in)\.)[a-z0-9][a-z0-9-]{0,62}(?:\.[a-z0-9][a-z0-9-]{0,62})+(?::[0-9]{1,5})?$/.test(modelId)),
    "Choose a directly hosted foundation-model ARN in the deployment Region.");
  requireValue(!gpuIp || (isIPv4(gpuIp) && /^(?:10\.|172\.(?:1[6-9]|2[0-9]|3[01])\.|192\.168\.)/.test(gpuIp)),
    "The optional TCP 8000 destination must be one RFC1918 IPv4 address.");
  return { region, bucket, subnet, stack, model, gpuIp };
}

function awsClient(region) {
  return (service, operation, ...argv) => {
    const result = shellFree("aws", [service, operation, "--no-cli-pager", "--region", region, "--output", "json", ...argv], {
      env: { ...process.env, AWS_CLI_AUTO_PROMPT: "off", AWS_IGNORE_CONFIGURED_ENDPOINT_URLS: "true" },
    });
    return result.trim() ? JSON.parse(result) : {};
  };
}

function publicBlocks(call, service, ...args) {
  try {
    return call(service, "get-public-access-block", ...args).PublicAccessBlockConfiguration ?? {};
  } catch (error) {
    // Either account or bucket settings may supply any of the four effective controls.
    if (["NoSuchPublicAccessBlockConfiguration", "AccessDenied", "AccessDeniedException", "Forbidden"].includes(error.serviceCode)) return {};
    throw error;
  }
}

export function preflight(opts, call) {
  const { region, bucket, subnet, model } = opts;
  const identity = call("sts", "get-caller-identity");
  const account = identity.Account;
  requireValue(/^\d{12}$/.test(account) && /^arn:aws:/.test(identity.Arn), "Cannot verify the AWS account.");
  const scope = ["--bucket", bucket, "--expected-bucket-owner", account];
  const location = call("s3api", "get-bucket-location", ...scope).LocationConstraint;
  const bucketRegion = location === null ? "us-east-1" : location === "EU" ? "eu-west-1" : location;
  requireValue(bucketRegion === region, "The release bucket must be in the selected Region.");
  requireValue(call("s3api", "get-bucket-versioning", ...scope).Status === "Enabled", "Enable versioning on the release bucket.");
  const encryption = call("s3api", "get-bucket-encryption", ...scope).ServerSideEncryptionConfiguration?.Rules;
  requireValue(encryption?.length === 1 && encryption[0].ApplyServerSideEncryptionByDefault?.SSEAlgorithm === "AES256",
    "Use a release bucket with SSE-S3 default encryption. The application role has no KMS key permissions.");
  const bucketBlocks = publicBlocks(call, "s3api", ...scope);
  const accountBlocks = publicBlockKeys.every(k => bucketBlocks[k] === true) ? {} : publicBlocks(call, "s3control", "--account-id", account);
  requireValue(publicBlockKeys.every(k => bucketBlocks[k] === true || accountBlocks[k] === true),
    "All four effective S3 Block Public Access settings must be verifiable.");
  const subnets = call("ec2", "describe-subnets", "--subnet-ids", subnet).Subnets;
  const network = subnets?.[0];
  requireValue(subnets?.length === 1 && network.SubnetId === subnet && network.State === "available" &&
    network.OwnerId === account && /^vpc-(?:[a-f0-9]{8}|[a-f0-9]{17})$/.test(network.VpcId) &&
    typeof network.AvailabilityZone === "string" && network.AvailabilityZone.startsWith(region),
    "Cannot verify an available subnet in this account and Region.");
  if (model) {
    const info = call("bedrock", "get-foundation-model", "--model-identifier", model).modelDetails;
    requireValue(info?.modelArn === model && info.responseStreamingSupported === true && info.inferenceTypesSupported?.includes("ON_DEMAND"),
      "The selected regional model must advertise streaming and on-demand inference.");
  }
  return { account, vpc: network.VpcId, zone: network.AvailabilityZone };
}

async function sha256(path) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

// Keep private or unrelated files out of the archive even before it reaches Docker.
export function buildSource(path) {
  return ["LICENSE", "package.json", "package-lock.json", "next.config.mjs", "scripts/workspace.mjs",
    "deploy/aws/Dockerfile", "deploy/aws/Dockerfile.dockerignore", "deploy/aws/workspace.mjs"].includes(path) ||
    /^app\/[\w[\]./-]+\.(?:js|jsx|mjs|css)$/.test(path) || /^lib\/[\w./-]+\.mjs$/.test(path) ||
    /^public\/brand\/(?:apple-touch-icon|icon|talent-os)\.png$/.test(path);
}

async function buildBundle(dir) {
  const git = (...args) => shellFree("git", ["-C", sourceRoot, ...args]);
  const commit = git("rev-parse", "--verify", "HEAD^{commit}").trim();
  requireValue(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit), "Cannot identify the committed release.");
  process.stderr.write(`Building Linux amd64 release from commit ${commit}\n`);
  const template = join(dir, "template.yaml");
  writeFileSync(template, git("show", `${commit}:deploy/aws/template.yaml`), { mode: 0o600 });
  const context = join(dir, "source.tar");
  const sources = [];
  for (const entry of git("ls-tree", "-r", "-z", commit).split("\0").filter(Boolean)) {
    const [metadata, path] = entry.split("\t");
    if (!buildSource(path)) continue;
    requireValue(/^100(?:644|755) blob /.test(metadata), "Application source must be a regular Git file.");
    sources.push(path);
  }
  git("--literal-pathspecs", "archive", "--format=tar", `--output=${context}`, commit, "--", ...sources);
  const fd = openSync(context, "r");
  const iid = join(dir, "image.id");
  try {
    shellFree("docker", ["buildx", "build", "--platform", "linux/amd64", "--provenance=false", "--load", "--iidfile", iid,
      "--file", "deploy/aws/Dockerfile", "-"], { stdio: [fd, 2, 2] });
  } finally {
    closeSync(fd);
  }
  const ref = readFileSync(iid, "utf8").trim();
  requireValue(idPattern.test(ref), "Docker returned an invalid image identifier.");
  const info = JSON.parse(shellFree("docker", ["image", "inspect", ref]))[0];
  requireValue(info?.Os === "linux" && info.Architecture === "amd64" && info.Config?.User === "10001:10001" && idPattern.test(info.Id),
    "The release image must run Linux amd64 as the application user.");
  const archive = join(dir, "app.tar");
  shellFree("docker", ["image", "save", "--output", archive, info.Id], { stdio: ["ignore", 2, 2] });
  const manifest = { sourceCommit: commit, artifactSha256: await sha256(archive), artifactBytes: statSync(archive).size,
    imageIdSha256: info.Id.slice(7), templateSha256: await sha256(template), templateBytes: statSync(template).size };
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600 });
  return manifest;
}

export function stageObject(call, { bucket, account, key, path, digest, size }) {
  const scope = ["--bucket", bucket, "--key", key, "--expected-bucket-owner", account];
  const checksum = Buffer.from(digest, "hex").toString("base64");
  for (let attempt = 0; attempt < 3; attempt++) {
    let version;
    try {
      version = call("s3api", "put-object", ...scope, "--if-none-match", "*", "--body", path,
        "--checksum-algorithm", "SHA256", "--checksum-sha256", checksum).VersionId;
      requireValue(validVersion(version), "The uploaded object has no usable version ID.");
    } catch (error) {
      if (error.serviceCode === "ConditionalRequestConflict" && attempt < 2) continue;
      if (error.serviceCode !== "PreconditionFailed") throw error;
    }
    const which = version ? [`--version-id=${version}`] : [];
    const head = call("s3api", "head-object", ...scope, "--checksum-mode", "ENABLED", ...which);
    requireValue(validVersion(head.VersionId) && (!version || version === head.VersionId) &&
      head.ChecksumSHA256 === checksum && head.ContentLength === size && head.ServerSideEncryption === "AES256",
      "The release object's version, size, SHA-256 or SSE-S3 encryption could not be verified.");
    return head.VersionId;
  }
  throw new Error("S3 could not confirm the release.");
}

function validVersion(version) {
  return typeof version === "string" && version !== "null" && /^[A-Za-z0-9._+=/-]{1,1024}$/.test(version);
}

export function stageRelease(opts, accountInfo, manifest, dir, call) {
  const { bucket, region, stack, subnet, model } = opts;
  const { account, vpc, zone } = accountInfo;
  const artifactKey = `talent-os/releases/${manifest.artifactSha256}/app.tar`;
  const templateKey = `talent-os/releases/${manifest.templateSha256}/template.yaml`;
  const template = join(dir, "template.yaml");
  call("cloudformation", "validate-template", "--template-body", `file://${template}`);
  const asVersion = (key, path, digest, size) => stageObject(call, { bucket, account, key, path, digest, size });
  const artifactVersion = asVersion(artifactKey, join(dir, "app.tar"), manifest.artifactSha256, manifest.artifactBytes);
  const templateVersion = asVersion(templateKey, template, manifest.templateSha256, manifest.templateBytes);
  const templateUrl = new URL(`https://s3.${region}.amazonaws.com/${bucket}/${templateKey}`);
  templateUrl.searchParams.set("versionId", templateVersion);
  const params = new URLSearchParams({ templateURL: templateUrl.href, stackName: stack,
    param_ArtifactBucket: bucket, param_ArtifactKey: artifactKey, param_ArtifactVersionId: artifactVersion,
    param_ArtifactSha256: manifest.artifactSha256, param_ImageIdSha256: manifest.imageIdSha256,
    param_VpcId: vpc, param_SubnetId: subnet, param_AvailabilityZone: zone });
  if (model) params.set("param_BedrockModelArn", model);
  if (opts.gpuIp) params.set("param_PrivateGpuIpv4", opts.gpuIp);
  return `https://${region}.console.aws.amazon.com/cloudformation/home?region=${region}#/stacks/create/review?${params}`;
}

async function main(argv) {
  const opts = optionsFor(argv);
  if (opts.help) return console.log(help);
  const call = opts.directory ? null : awsClient(opts.region);
  const accountInfo = call && preflight(opts, call);
  const dir = mkdtempSync(join(tmpdir(), "talent-release-"));
  try {
    if (opts.directory) requireValue(!statSync(opts.directory, { throwIfNoEntry: false }), "Choose a new bundle directory.");
    const manifest = await buildBundle(dir);
    if (opts.directory) {
      mkdirSync(opts.directory, { mode: 0o700 });
      for (const file of ["app.tar", "template.yaml", "manifest.json"])
        copyFileSync(join(dir, file), join(opts.directory, file), constants.COPYFILE_EXCL);
      console.log(`Release bundle written to ${opts.directory}`);
    } else {
      const url = stageRelease(opts, accountInfo, manifest, dir, call);
      console.error(`Source ${manifest.sourceCommit}\nArchive SHA-256 ${manifest.artifactSha256}\nImage ID sha256:${manifest.imageIdSha256}\nTemplate SHA-256 ${manifest.templateSha256}`);
      console.log(url);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
