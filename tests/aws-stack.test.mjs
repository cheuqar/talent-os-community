import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { login } from "../lib/store.mjs";
import { checkPlaybackAccess, importInterview } from "../lib/interviews.mjs";
import { setup } from "./support.mjs";

const deploy = (name) => fileURLToPath(new URL("../deploy/aws/" + name, import.meta.url));
const read = (name) => readFileSync(deploy(name), "utf8").replaceAll("\r\n", "\n");
const template = read("template.yaml");
const body = template
  .split("\n              - |\n")[1]
  .split("\nOutputs:")[0]
  .replace(/^ {16}/gm, "");
const admin = body.split("<<'ADMIN'\n")[1].split("\nADMIN\n")[0];

function pattern(parameter) {
  const section = template.split("\n  " + parameter + ":\n")[1].split(/\n  \w/)[0];
  return new RegExp("^(?:" + section.match(/AllowedPattern: '([^']+)'/)[1] + ")$");
}

test("private CPU stack has one host, one staff port and a retained encrypted disk", () => {
  assert.equal(template.match(/Type: AWS::EC2::Instance\b/g)?.length, 1);
  assert.doesNotMatch(
    template,
    /SecurityGroupIngress|KeyName:|AWS::SageMaker|AWS::Bedrock|AWS::EC2::EIP/,
  );
  assert.match(template, /AllowedValues: \[t3.medium, t3.large, m6i.large, m7i.large\]/);
  assert.match(template, /AssociatePublicIpAddress: false/);
  assert.match(template, /HttpTokens: required\s+HttpPutResponseHopLimit: 1/);
  assert.match(template, /sessionType: Port[\s\S]+properties:\s+portNumber: '4387'/);
  assert.doesNotMatch(template, /host: '{{|portNumber: '{{/);
  assert.match(
    template,
    /Type: AWS::EC2::Volume\s+DeletionPolicy: Retain\s+UpdateReplacePolicy: Retain/,
  );
  assert.equal(template.match(/Encrypted: true/g)?.length, 2);
  assert.match(template, /Device: \/dev\/sdf\s+VolumeId: !Ref DataVolume/);
  assert.match(template, /SnapshotId: !If \[Restoring, !Ref RestoreSnapshotId/);
  assert.match(template, /ResourceSignal:/);
  assert.match(body, /trap finish EXIT/);
  assert.match(body, /cfn-signal --exit-code "\$result"/);
  assert.match(
    body,
    /RequiresMountsFor=\/srv\/talent-os\s+AssertPathIsMountPoint=\/srv\/talent-os/,
  );
  assert.match(admin, /findmnt -n -M .* -t ext4/);
  assert.match(admin, /lsblk -dno SERIAL/);
  assert.match(admin, /blkid -p -s UUID/);
  assert.match(admin, /--header @- "\$imds\/user-data"/);
  assert.match(admin, /sha256sum --check --strict --status "\$config\/launch.sha256"/);
  assert.doesNotMatch(admin, /mkfs|docker (load|pull)|cfn-signal|set -x/);
});

test("role, release and optional private inference inputs are narrowly scoped", () => {
  const key = pattern("ArtifactKey");
  const version = pattern("ArtifactVersionId");
  const gpu = pattern("PrivateGpuIpv4");
  const model = pattern("BedrockModelArn");
  assert.ok(key.test("talent-os/releases/" + "e".repeat(64) + "/app.tar"));
  assert.ok(version.test("aB/5+=.9"));
  assert.ok(!version.test("null"));
  assert.ok(gpu.test("") && model.test(""));
  for (const ip of ["10.0.2.10", "172.16.0.1", "172.31.255.200", "192.168.1.2"])
    assert.ok(gpu.test(ip));
  for (const ip of ["8.8.8.8", "169.254.169.254", "10.0.0.0/8", "172.32.0.1", "10.1.1.555"])
    assert.ok(!gpu.test(ip));
  const arn = "arn:aws:bedrock:us-west-2::foundation-model/";
  assert.ok(model.test(arn + "example.test-model:0"));
  assert.ok(!model.test(arn + "us.example.test-model:0"));
  assert.ok(!key.test("../data"));
  for (const bad of ["*", "$(id)", "';exit", "x\nmalicious"]) {
    for (const regex of [
      key,
      version,
      gpu,
      model,
      pattern("ArtifactBucket"),
      pattern("RestoreSnapshotId"),
    ]) {
      assert.ok(!regex.test(bad));
    }
    assert.ok(!model.test(arn + "example.test" + bad));
  }
  assert.match(
    template,
    /- AllowGpuPort\s+- IpProtocol: tcp\s+FromPort: 8000\s+ToPort: 8000\s+CidrIp: !Sub '\$\{PrivateGpuIpv4\}\/32'/,
  );
  assert.match(
    template,
    /Action: s3:GetObjectVersion\s+Resource: !Sub 'arn:.*:s3:::\$\{ArtifactBucket\}\/\$\{ArtifactKey\}'/,
  );
  assert.match(template, /s3:VersionId: !Ref ArtifactVersionId/);
  assert.match(template, /s3:ResourceAccount: !Ref AWS::AccountId/);
  assert.match(
    template,
    /- UseBedrock[\s\S]+Action: bedrock:InvokeModelWithResponseStream\s+Resource: !Ref BedrockModelArn/,
  );
  assert.match(template, /aws:RequestedRegion: !Ref AWS::Region/);
  assert.equal(template.match(/Resource: '\*'/g)?.length, 1);
  assert.doesNotMatch(
    template,
    /ManagedPolicyArns|Action: (?:s3|bedrock|ssm):\*|AccessKeyId|TALENT_PASSWORD=/,
  );
  assert.ok(body.indexOf("sha256sum --check") < body.indexOf("docker image load"));
  assert.match(body, /--version-id="\$version" --expected-bucket-owner "\$account"/);
  assert.match(body, /linux\/amd64 \$image 10001:10001/);
});

test("the pinned Linux build excludes host data and serves only loopback", () => {
  const docker = read("Dockerfile");
  const allowlist = read("Dockerfile.dockerignore")
    .split("\n")
    .filter((line) => line && !line.startsWith("#"));
  assert.equal(allowlist.shift(), "**");
  assert.ok(allowlist.includes("!lib/**/*.mjs"));
  assert.ok(
    allowlist.every((line) =>
      /^!(?:package(?:-lock)?\.json|next\.config\.mjs|LICENSE|(?:app|lib)\/\*\*\/\*\.(?:mjs|js|jsx|css)|public\/brand\/\*\.png|(?:deploy\/aws|scripts)\/workspace\.mjs)$/.test(
        line,
      ),
    ),
  );
  assert.match(docker, /FROM node:24\..*@sha256:[a-f0-9]{64} AS base/);
  assert.match(docker, /npm ci .*--ignore-scripts/);
  assert.match(docker, /RUN --network=none .*npm run build/);
  assert.match(docker, /USER 10001:10001/);
  assert.match(docker, /"--hostname", "127.0.0.1", "--port", "4387"/);
  assert.match(admin, /--pull=never .*--read-only/);
  assert.match(admin, /--security-opt no-new-privileges --cap-drop ALL/);
  assert.match(admin, /--network none -i "\$image" node deploy\/aws\/workspace.mjs/);
  assert.match(admin, /--network host --name talent-os --env-file/);
  assert.match(admin, /review:approve-restore\)\s+maintain prepare-restore/);
});

// Evaluate only the disk policy with fake builtins and no programs on PATH.
// There are no block devices, root privileges, AWS credentials or network calls.
test(
  "format only a demonstrably blank new volume, reject failed probes and unsafe restores",
  {
    skip: process.platform === "win32",
  },
  () => {
    for (const input of [body, admin]) {
      const result = spawnSync("/bin/bash", ["-n"], { input, encoding: "utf8" });
      assert.equal(result.status, 0, result.stderr);
    }
    const start = body.indexOf('if [[ -z "$snapshot" ]]');
    const end = body.indexOf("install -d", start);
    assert.ok(start > 0 && end > start);
    const fragment = body.slice(start, end);
    assert.doesNotMatch(fragment, /\/dev\/|\/etc\/|\/usr\/|\/opt\//);
    const probe = (env, success, formats) => {
      const result = spawnSync("/bin/bash", ["-s"], {
        env: {
          PATH: "/missing",
          snapshot: "",
          disk: "fixture",
          signature: "",
          valid: "yes",
          probeStatus: "0",
          ...env,
        },
        encoding: "utf8",
        input: [
          "set -euo pipefail",
          'wipefs() { echo "$signature"; return "$probeStatus"; }',
          "mkfs.ext4() { echo formatted; valid=yes; }",
          'blkid() { [[ "$valid" == yes ]] || return 2; case "$3" in TYPE) echo ext4;; LABEL) echo talent-os-data;; UUID) echo 00000000-0000-0000-0000-000000000000;; esac; }',
          fragment,
        ].join("\n"),
      });
      assert.equal(result.status === 0, success, result.stderr);
      assert.equal(result.stdout.trim(), formats ? "formatted" : "");
    };
    probe({ valid: "no" }, true, true);
    probe({ signature: "ext4" }, false, false);
    probe({ probeStatus: "1" }, false, false);
    probe({ snapshot: "snap", valid: "no" }, false, false);
    probe({ snapshot: "snap" }, true, false);
  },
);

function installation(t) {
  const cwd = mkdtempSync(join(tmpdir(), "talent-stack-"));
  const connections = [];
  t.after(() => {
    for (const connection of connections) {
      if (connection.open) connection.close();
    }
    rmSync(cwd, { recursive: true, force: true });
  });
  const data = join(cwd, "data");
  mkdirSync(data);
  const db = (name) => join(data, name, "portfolio.sqlite");
  const open = (name) => {
    const connection = new Database(db(name));
    connections.push(connection);
    return connection;
  };
  const run = (args, input = "", expected = 0) => {
    const result = spawnSync(process.execPath, [deploy("workspace.mjs"), ...args], {
      cwd,
      env: { TALENT_WORKSPACE: "agency" },
      encoding: "utf8",
      input,
    });
    if (input) assert.ok(!(result.stdout + result.stderr).includes(input));
    assert.equal(result.status, expected, result.stderr);
    return result.stdout;
  };
  return { run, data, db, open };
}

test("first-use manager is private, cannot be reset by replay, and a restart preserves sessions", (t) => {
  const { run, data, db, open } = installation(t);
  const password = "fictional private password";
  run(["initial"], "too short", 1);
  assert.ok(!existsSync(db("agency")));
  run(["initial"], password);
  run(["initial"], password + "2", 1);
  run(["user", "recruiter", "Recruiter"], password);
  const agency = open("agency");
  const rows = agency.prepare("SELECT id, admin FROM users ORDER BY id").all();
  assert.deepEqual(rows, [
    { id: "manager", admin: 1 },
    { id: "recruiter", admin: 0 },
  ]);
  login(agency, "manager", password);
  run(["check"]);
  assert.equal(agency.prepare("SELECT count(*) FROM sessions").pluck().get(), 1);
  writeFileSync(
    join(data, "agency/organizations.json"),
    JSON.stringify([{ id: "new", name: "New", workspace: "new" }]),
  );
  run(["prepare-restore"], "", 1);
  assert.ok(!existsSync(db("new")));
  writeFileSync(join(data, "agency/organizations.json"), "{");
  run(["check"], "", 1);
});

test("restore clears every workspace, including dormant copies, and fails closed on a corrupt database", (t) => {
  const { run, data, db } = installation(t);
  const orgs = ["agency", "north", "dormant"];
  for (const name of orgs) {
    mkdirSync(join(data, name));
    const sample = setup(db(name));
    login(sample.db, "lead", "fictional-password");
    sample.db.close();
  }
  writeFileSync(
    join(data, "agency/organizations.json"),
    JSON.stringify([{ id: "north", name: "North", workspace: "north" }]),
  );
  run(["prepare-restore"]);
  for (const name of orgs) {
    const check = new Database(db(name));
    assert.equal(check.prepare("SELECT count(*) FROM sessions").pluck().get(), 0);
    assert.equal(check.prepare("SELECT count(*) FROM users").pluck().get(), 2);
    check.close();
  }
  writeFileSync(db("north"), "not a SQLite database");
  run(["prepare-restore"], "", 1);
  run(["check"], "", 1);
});

test("offline review preserves opening grants and withdrawal authentication before reopening", (t) => {
  const { run, data, db, open } = installation(t);
  mkdirSync(join(data, "agency"));
  const sample = setup(db("agency"));
  const opening = sample.add("fixed", 2, { restricted: true, grantCreator: true });
  sample.submit("application", opening, { name: "Example" });
  const person = sample.db
    .prepare("SELECT person FROM applications WHERE opening=?")
    .get(opening).person;
  const bytes = Buffer.alloc(72);
  bytes.write("RIFF");
  bytes.write("WAVE", 8);
  const { id } = importInterview(sample.db, "lead", { opening, person, bytes, consent: true });
  sample.db.close();
  run(["prepare-restore"]);
  const review = (...args) => ["reconcile", "agency", ...args];
  const password = "fictional-password";
  run(review("grant", "second", "opening", opening, "read"));
  run(review("withdraw", "second", id, "0"), password, 1);
  run(review("withdraw", "lead", id, "1"), password, 1);
  run(review("withdraw", "lead", id, "0"), "invalid", 1);
  assert.match(run(review("withdraw", "lead", id, "0"), password), /^withdrawal-/);
  run(review("revoke", "second", "opening", opening));
  run(review("disable", "second"));
  run(review("disable", "lead"), "", 1);
  run(["reconcile", "../agency", "disable", "lead"], "", 1);
  run(["prepare-restore"]);
  const restored = open("agency");
  assert.equal(restored.prepare("SELECT count(*) FROM sessions").pluck().get(), 0);
  assert.equal(
    restored.prepare("SELECT count(*) FROM grants WHERE actor='second'").pluck().get(),
    0,
  );
  assert.equal(restored.prepare("SELECT enabled FROM users WHERE id='second'").pluck().get(), 0);
  assert.throws(() => checkPlaybackAccess(restored, "lead", id), { status: 404 });
});

test("a saved manager can resume setup without a reset, a new session or a second account", (t) => {
  const { run, db, open } = installation(t);
  const password = "fictional saved password";
  const resume = ["resume-initial"];
  run(resume, password, 1);
  assert.ok(!existsSync(db("agency")));
  run(["initial"], password);
  run(resume, "fictional wrong password", 1);
  run(resume, password);
  run(["user", "spare", "Spare", "--admin"], "fictional spare password");
  const agency = open("agency");
  login(agency, "manager", password);
  const rows = (table) => agency.prepare("SELECT * FROM " + table + " ORDER BY rowid").all();
  const accounts = rows("users");
  const sessions = rows("sessions");
  run(resume, password);
  run(resume, "fictional spare password", 1);
  run(["resume-initial", "spare"], "fictional spare password", 1);
  assert.deepEqual(rows("users"), accounts);
  assert.deepEqual(rows("sessions"), sessions);
  agency.prepare("UPDATE users SET admin=0 WHERE id='manager'").run();
  run(resume, password, 1);
  agency.prepare("UPDATE users SET admin=1, enabled=0 WHERE id='manager'").run();
  run(resume, password, 1);
});

test("a partially initialized database without a saved manager remains offline and untouched", (t) => {
  const { run, data, db } = installation(t);
  mkdirSync(join(data, "agency"));
  const unused = new Database(db("agency"));
  unused.exec("CREATE TABLE users(id TEXT, admin INTEGER, enabled INTEGER)");
  unused.close();
  const before = readFileSync(db("agency"));
  run(["resume-initial"], "fictional saved password", 1);
  run(["initial"], "fictional new password", 1);
  assert.deepEqual(readFileSync(db("agency")), before);
});

test(
  "the actual setup branches reject restores and retry a failed service enable",
  {
    skip: process.platform === "win32",
  },
  (t) => {
    const config = mkdtempSync(join(tmpdir(), "talent-admin-"));
    t.after(() => rmSync(config, { recursive: true, force: true }));
    const start = admin.indexOf('case "$state:');
    assert.ok(start > 0);
    const dispatch = admin.slice(start);
    const marker = join(config, "initial-volume");
    const invoke = (state, auth, unit) =>
      spawnSync("/bin/bash", ["-s", "--", "resume-initial"], {
        env: {
          PATH: "/missing",
          config,
          state,
          serial: "volabc",
          auth: String(auth),
          unit: String(unit),
        },
        encoding: "utf8",
        input: [
          "set -euo pipefail",
          'authenticate() { [[ "$2" == resume-initial ]] || exit 1; return "$auth"; }',
          'maintain() { [[ "$1" == check ]] || exit 1; }',
          'mv() { echo "$(<"$1")" >"$2"; }',
          'systemctl() { echo "$*"; return "$unit"; }',
          dispatch,
        ].join("\n"),
      });
    const blocked = (state, auth = 0) => {
      const result = invoke(state, auth, 0);
      assert.notEqual(result.status, 0);
      assert.equal(result.stdout, "");
      assert.ok(!existsSync(join(config, "state")));
    };
    blocked("active");
    writeFileSync(marker, "volwrong\n");
    blocked("new");
    writeFileSync(marker, "volabc\n");
    blocked("review");
    blocked("new", 1);
    blocked("active", 1);
    assert.equal(invoke("new", 0, 17).status, 17);
    const savedState = readFileSync(join(config, "state"), "utf8").trim();
    assert.equal(savedState, "active");
    const retry = invoke(savedState, 0, 0);
    assert.equal(retry.status, 0, retry.stderr);
    assert.equal(retry.stdout.trim(), "enable --now talent-os.service");
  },
);
