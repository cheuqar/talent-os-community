import { profileRevision } from "../lib/profile-version.mjs";
import { connect, uid, addUser } from "../lib/store.mjs";
import { command } from "../lib/commands.mjs";
import { history, project } from "../lib/timeline.mjs";
export function setup(filename = ":memory:") {
  const db = connect(filename);
  addUser(db, "lead", "Lead", "fictional-password", true);
  addUser(db, "second", "Second", "fictional-password");
  let t = Date.parse("2026-10-01T03:00:00Z");
  const clock = () => new Date(++t).toISOString();
  const version = (id) =>
    db.prepare("SELECT version FROM openings WHERE id=?").get(id)?.version;
  function submit(op, target, payload = {}, a = "lead", opts = {}) {
    return command(
      db,
      a,
      {
        op,
        target,
        payload,
        id: uid("cmd"),
        version:
          op === "editTalent" ? profileRevision(db, target) : version(target),
      },
      { clock, ...opts },
    );
  }
  const client = submit("client", "workspace", { name: "Test Client" }).id;
  const batch = submit("batch", client, { name: "Wave" }).id;
  const add = (mode = "fixed", target = 1, p = {}) =>
    submit("intake", client, {
      request: "test",
      line: uid("line"),
      title: "Test opening",
      mode,
      target,
      owner: "lead",
      ...p,
    }).id;
  const state = (o) => project(history(db, o));
  function offer(o, name = "Fictional Person") {
    submit("application", o, { name });
    const cycle = Object.keys(state(o).cycles).at(-1);
    submit("issue", o, { cycle, expires: "2099-12-31", planned: "2026-12-01" });
    return Object.keys(state(o).offers).at(-1);
  }
  function place(o) {
    submit("accept", o, { offer: offer(o) });
    return Object.keys(state(o).placements).at(-1);
  }
  return {
    db,
    clock,
    client,
    batch,
    version,
    submit,
    add,
    state,
    offer,
    place,
    setTime: (ms) => {
      t = Date.parse(ms);
    },
  };
}
