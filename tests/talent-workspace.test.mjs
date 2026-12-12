import { command } from "../lib/commands.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./support.mjs";
import { grant } from "../lib/scope.mjs";
import { overview } from "../lib/read.mjs";
import {
  candidateCv,
  replaceCv,
  talentDirectory,
  talentProfile,
} from "../lib/talent.mjs";

test("directory searches visible roles while private CVs and shared applications keep separate scopes", () => {
  const { db, add, submit, client } = setup();
  try {
    const { id } = submit("talent", "workspace", {
      name: "River Tan",
      headline: "Data engineer",
      background: "Builds lakehouse pipelines.",
    });
    const one = add("fixed", 1, { title: "Analytics engineer" });
    const secret = add("fixed", 1, {
      title: "Restricted search",
      restricted: true,
      grantCreator: true,
    });
    submit("application", one, { person: id });
    submit("application", secret, { person: id });
    grant(db, "second", "opening", one, "read");
    replaceCv(db, "lead", id, "履歷.pdf", Buffer.from("%PDF-example"));
    assert.equal(talentDirectory(db, "lead", { q: "lakehouse" }).total, 1);
    assert.equal(
      talentDirectory(db, "second", { q: "Analytics engineer" }).total,
      1,
    );
    assert.equal(talentDirectory(db, "second", { q: "lakehouse" }).total, 0);
    assert.equal(
      talentDirectory(db, "second", { q: "Restricted search" }).total,
      0,
    );
    const reader = talentProfile(db, "second", id);
    assert.equal(reader.applications.length, 1);
    assert.equal(reader.applications[0].clientName, "");
    assert.equal(reader.applications[0].rounds[0].stage, "applied");
    assert.equal(reader.filename, undefined);
    assert.equal(reader.background, undefined);
    assert.throws(() => candidateCv(db, "second", id), { status: 404 });
    assert.throws(
      () => replaceCv(db, "second", id, "x.pdf", Buffer.from("%PDF-")),
      { status: 403 },
    );
    assert.throws(
      () => submit("talent", "workspace", { name: "Other" }, "second"),
      { status: 403 },
    );
    assert.throws(
      () => replaceCv(db, "lead", id, "x.pdf", Buffer.from("text")),
      { status: 422 },
    );
    assert.equal(candidateCv(db, "lead", id).bytes.toString(), "%PDF-example");
    assert.equal(talentProfile(db, "lead", id).applications.length, 2);
    grant(db, "second", "client", client, "label");
    assert.equal(
      talentProfile(db, "second", id).applications[0].clientName,
      "Test Client",
    );
    grant(db, "second", "opening", one, null);
    assert.throws(() => talentProfile(db, "second", id), { status: 404 });
  } finally {
    db.close();
  }
});

test("agenda uses current offer revisions and placement tasks within the actor's live grants", () => {
  const { db, add, offer, place, state, submit } = setup();
  try {
    const id = add("fixed", 3);
    place(id);
    offer(id, "Open Offer");
    const cycle = Object.values(state(id).cycles).at(-1).id;
    submit("issue", id, {
      cycle,
      planned: "2027-02-01",
      expires: "2099-12-31",
    });
    assert.deepEqual(overview(db, "lead").types, {
      followup: 2,
      offer: 1,
      expired: 0,
      start: 1,
      opening: 0,
    });
    assert.equal(
      overview(db, "lead", { kind: "offer" }).rows[0].title,
      "Open Offer",
    );
    assert.equal(overview(db, "second").total, 0);
    grant(db, "second", "opening", id, "read");
    assert.equal(overview(db, "second", { mine: "1" }).total, 0);
    assert.equal(overview(db, "second", { kind: "followup" }).total, 2);
    assert.equal(overview(db, "second").rows[0].client, "");
  } finally {
    db.close();
  }
});

test("a creator can enrich an older application profile while shared names require all related management grants", () => {
  const { db, add, submit } = setup();
  try {
    const ordinary = add(),
      restricted = add("fixed", 1, { restricted: true, grantCreator: true });
    grant(db, "second", "opening", ordinary, "manage");
    submit("application", ordinary, { name: "Robin Example" }, "second");
    const { person } = db
      .prepare("SELECT person FROM applications WHERE opening=?")
      .get(ordinary);
    assert.equal(talentProfile(db, "second", person).canClaim, true);
    assert.equal(talentProfile(db, "lead", person).canClaim, false);
    submit("claimTalent", person, {}, "second");
    submit("application", restricted, { person });
    assert.equal(talentProfile(db, "second", person).canRename, false);
    assert.throws(
      () => submit("editTalent", person, { name: "Changed" }, "second"),
      { status: 403 },
    );
    submit(
      "editTalent",
      person,
      { name: "Robin Example", headline: "Operations lead" },
      "second",
    );
    assert.equal(
      talentProfile(db, "second", person).headline,
      "Operations lead",
    );
    const other = add();
    submit("application", other, {
      name: "Riley Example",
      createProfile: true,
    });
    const p = db
      .prepare("SELECT person FROM applications WHERE opening=?")
      .get(other);
    assert.equal(talentProfile(db, "lead", p.person).curated, true);
  } finally {
    db.close();
  }
});

test("past offer deadlines and completed cycles have explicit states", () => {
  const { db, add, submit, state } = setup();
  try {
    const o = add();
    submit("application", o, { name: "Harbor Example" });
    const c = Object.values(state(o).cycles)[0];
    submit("issue", o, {
      cycle: c.id,
      expires: "2026-10-01",
      planned: "2026-10-10",
    });
    const closedOffer = Object.values(state(o).offers)[0];
    const { person } = db
      .prepare("SELECT person FROM applications WHERE opening=?")
      .get(o);
    assert.equal(overview(db, "lead", { kind: "expired" }).total, 1);
    assert.equal(overview(db, "lead", { kind: "offer" }).total, 0);
    assert.equal(
      talentProfile(db, "lead", person).applications[0].rounds[0].stage,
      "expired",
    );
    submit("withdraw", o, { offer: closedOffer.id });
    submit("status", o, { status: "closed", reason: "Search concluded" });
    assert.equal(
      talentProfile(db, "lead", person).applications[0].rounds[0].active,
      false,
    );
  } finally {
    db.close();
  }
});

test("editing a talent profile requires the current text revision", () => {
  const { db, submit } = setup();
  try {
    const { id } = submit("talent", "workspace", { name: "Jordan Example" });
    const original = talentProfile(db, "lead", id).profileVersion;
    const edit = (key, headline) =>
      command(db, "lead", {
        id: key,
        op: "editTalent",
        target: id,
        version: original,
        payload: { name: "Jordan Example", headline },
      });
    edit("first-tab", "Operations");
    assert.throws(() => edit("stale-tab", "Obsolete entry"), { status: 409 });
    assert.equal(talentProfile(db, "lead", id).headline, "Operations");
  } finally {
    db.close();
  }
});
