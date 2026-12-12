import test from "node:test";
import assert from "node:assert/strict";
import { buildSource, optionsFor, preflight, stageObject, stageRelease } from "../scripts/aws-launch.mjs";

const account = "111122223333";
const input = ["--region", "us-east-1", "--bucket", "example-private-release", "--subnet", "subnet-12345678"];
const opts = optionsFor(input);
const fields = ["BlockPublicAcls", "IgnorePublicAcls", "BlockPublicPolicy", "RestrictPublicBuckets"];
const modelArn = "arn:aws:bedrock:us-east-1::foundation-model/example.text-v1:0";
const flags = (...keys) => Object.fromEntries(keys.map(k => [k, true]));
const failAs = code => Object.assign(new Error(code), { serviceCode: code });

function catalog(overrides = {}) {
  const results = {
    "sts/get-caller-identity": { Account: account, Arn: `arn:aws:iam::${account}:role/test` },
    "s3api/get-bucket-location": { LocationConstraint: null },
    "s3api/get-bucket-versioning": { Status: "Enabled" },
    "s3api/get-bucket-encryption": { ServerSideEncryptionConfiguration: { Rules: [{ ApplyServerSideEncryptionByDefault: { SSEAlgorithm: "AES256" } }] } },
    "s3api/get-public-access-block": { PublicAccessBlockConfiguration: flags(...fields) },
    "ec2/describe-subnets": { Subnets: [{ SubnetId: opts.subnet, OwnerId: account, State: "available", VpcId: "vpc-12345678", AvailabilityZone: "us-east-1a" }] },
    ...overrides,
  };
  return (service, action, ...args) => {
    if (service === "s3api") assert.deepEqual(args, ["--bucket", opts.bucket, "--expected-bucket-owner", account]);
    const key = service + "/" + action;
    assert.ok(Object.hasOwn(results, key), `Unexpected API call ${key}`);
    const result = results[key];
    if (result instanceof Error) throw result;
    return result;
  };
}

test("launch arguments allow a local bundle or an explicit regional deployment", () => {
  assert.equal(optionsFor(["--help"]).help, true);
  assert.ok(optionsFor(["--bundle-only", "build"]).directory.endsWith("build"));
  assert.throws(() => optionsFor([...input, "--bundle-only", "build"]));
  assert.throws(() => optionsFor([...input, "--bedrock-model-arn", modelArn.replace("us-east", "us-west")]));
  assert.throws(() => optionsFor([...input, "--bedrock-model-arn", modelArn.replace("example.", "global.")]));
  assert.throws(() => optionsFor([...input, "--stack-name", "-invalid"]));
  assert.equal(optionsFor([...input, "--bedrock-model-arn", modelArn]).model, modelArn);
  assert.equal(optionsFor([...input, "--private-gpu-ip", "172.16.2.5"]).gpuIp, "172.16.2.5");
  assert.throws(() => optionsFor([...input, "--private-gpu-ip", "172.32.0.1"]));
});

test("only shipping application sources and build inputs go to Docker", () => {
  for (const path of ["app/org/[profile]/page.jsx", "lib/locales/core.mjs", "public/brand/icon.png", "deploy/aws/workspace.mjs"])
    assert.equal(buildSource(path), true);
  for (const path of ["data/agency/portfolio.sqlite", "public/brand/private.png", "lib/.env", "deploy/aws/keys", "tests/assistant.browser.mjs", "app/team/CV.pdf"])
    assert.equal(buildSource(path), false);
});

test("preflight checks bucket ownership, effective public blocks, versioning, subnet and selected model", () => {
  const network = { account, vpc: "vpc-12345678", zone: "us-east-1a" };
  assert.deepEqual(preflight(opts, catalog()), network);
  assert.deepEqual(preflight(opts, catalog({
    "s3api/get-public-access-block": { PublicAccessBlockConfiguration: flags(fields[0]) },
    "s3control/get-public-access-block": { PublicAccessBlockConfiguration: flags(...fields.slice(1)) },
  })), network);
  for (const change of [
    { "s3api/get-bucket-location": { LocationConstraint: "us-west-2" } },
    { "s3api/get-bucket-versioning": { Status: "Suspended" } },
    { "s3api/get-bucket-encryption": { ServerSideEncryptionConfiguration: { Rules: [{ ApplyServerSideEncryptionByDefault: { SSEAlgorithm: "aws:kms" } }] } } },
    { "ec2/describe-subnets": { Subnets: [] } },
    { "s3api/get-public-access-block": failAs("AccessDenied"), "s3control/get-public-access-block": {} },
  ]) assert.throws(() => preflight(opts, catalog(change)));
  const withModel = { ...opts, model: modelArn };
  assert.throws(() => preflight(withModel, catalog({ "bedrock/get-foundation-model": { modelDetails: {} } })));
  assert.deepEqual(preflight(withModel, catalog({
    "bedrock/get-foundation-model": { modelDetails: { modelArn, responseStreamingSupported: true, inferenceTypesSupported: ["ON_DEMAND"] } },
  })), network);
});

const asset = { bucket: opts.bucket, account, key: "talent-os/releases/test", path: "/file",
  digest: "ab".repeat(32), size: 214 };
const version = "file-version+/=";
const verified = { VersionId: version, ChecksumSHA256: Buffer.from(asset.digest, "hex").toString("base64"), ContentLength: 214, ServerSideEncryption: "AES256" };

test("content-addressed upload pins the returned version even when a concurrent writer wins", () => {
  for (const existing of [false, true]) {
    let puts = 0;
    const result = stageObject((_service, action, ...args) => {
      assert.ok(args.includes(account));
      if (action === "put-object") {
        assert.equal(args[args.indexOf("--if-none-match") + 1], "*");
        if (puts++ === 0) throw failAs("ConditionalRequestConflict");
        if (existing) throw failAs("PreconditionFailed");
        return { VersionId: version };
      }
      assert.equal(action, "head-object");
      assert.equal(args.includes("--version-id=" + version), !existing);
      return verified;
    }, asset);
    assert.equal(puts, 2);
    assert.equal(result, version);
  }
  for (const altered of [{ VersionId: "moved" }, { VersionId: "null" }, { ContentLength: 213 }, { ChecksumSHA256: "" }, { ServerSideEncryption: "aws:kms" }]) {
    assert.throws(() => stageObject((_service, action) => action === "put-object" ? { VersionId: version } : { ...verified, ...altered }, asset));
  }
});

test("console link uses both exact object versions and cannot create the stack or invoke a model", () => {
  const manifest = { artifactSha256: asset.digest, artifactBytes: 214, templateSha256: "cd".repeat(32), templateBytes: 92, imageIdSha256: "ef".repeat(32) };
  for (const model of ["", modelArn]) {
    const actions = [];
    const url = stageRelease({ ...opts, model, gpuIp: "10.0.2.20" }, { account, vpc: "vpc-12345678", zone: "us-east-1a" }, manifest, "/bundle",
      (_service, action, ...args) => {
        actions.push(action);
        if (action === "validate-template") return {};
        const template = args.some(a => a.endsWith("/template.yaml"));
        const id = (template ? "template" : "app") + "+v/==";
        if (action === "put-object") return { VersionId: id };
        return { VersionId: id, ChecksumSHA256: Buffer.from(template ? manifest.templateSha256 : manifest.artifactSha256, "hex").toString("base64"),
          ContentLength: template ? manifest.templateBytes : manifest.artifactBytes, ServerSideEncryption: "AES256" };
      });
    assert.deepEqual(actions, ["validate-template", "put-object", "head-object", "put-object", "head-object"]);
    const outer = new URL(url);
    assert.equal(outer.host, "us-east-1.console.aws.amazon.com");
    const parameters = new URLSearchParams(outer.hash.split("?")[1]);
    assert.equal(parameters.get("param_ArtifactVersionId"), "app+v/==");
    assert.equal(parameters.get("param_ArtifactKey"), `talent-os/releases/${asset.digest}/app.tar`);
    assert.equal(parameters.get("param_BedrockModelArn"), model || null);
    assert.equal(parameters.get("param_PrivateGpuIpv4"), "10.0.2.20");
    const template = new URL(parameters.get("templateURL"));
    assert.equal(template.host, "s3.us-east-1.amazonaws.com");
    assert.equal(template.searchParams.get("versionId"), "template+v/==");
  }
});
