// The marker lives in the same SQLite transaction as the public sample. It
// follows the example across restarts, renamed directories and backup copies.
export function markPublicExample(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS community_example(fixture TEXT PRIMARY KEY);
    INSERT OR IGNORE INTO community_example(fixture) VALUES('north-pier-retail');
  `);
}

function isPublicExample(db) {
  if (
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='community_example'",
      )
      .get() &&
    db
      .prepare(
        "SELECT 1 FROM community_example WHERE fixture='north-pier-retail'",
      )
      .get()
  )
    return true;

  // Older releases did not record provenance. Recognise their complete
  // North Pier intake and public account trio without reading credentials,
  // opening attachments, or writing a migration to an operator's database.
  const { count } = db
    .prepare(
      "SELECT count(*) AS count FROM users WHERE id IN ('lead','sales','audit')",
    )
    .get();
  if (count !== 3) return false;
  return Boolean(
    db
      .prepare(
        `
    SELECT 1 FROM intake i
    JOIN openings o ON o.id=i.opening AND o.client=i.client
    WHERE i.request='NPR-26' AND i.line IN ('1','2','3','4')
      AND o.ref='NPR-10'||i.line AND o.restricted=1
    GROUP BY i.client HAVING count(*)=4 LIMIT 1
  `,
      )
      .get(),
  );
}

export function demoLocalOnly(db, env = process.env) {
  return (
    env.TALENT_DEMO_LOCAL_ONLY === "1" ||
    (env.TALENT_DEMO_CLOUD !== "1" && isPublicExample(db))
  );
}
