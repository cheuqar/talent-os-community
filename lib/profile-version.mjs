import { fingerprint } from "./store.mjs";

export function profileRevision(db, id) {
  const profile = db
    .prepare(
      `SELECT p.name,f.headline,f.background FROM people p
    JOIN pool_profiles f ON f.person=p.id WHERE p.id=?`,
    )
    .get(id);
  return profile ? fingerprint(profile) : null;
}
