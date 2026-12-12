import { connect } from "../lib/store.mjs";

export function browserWorkspace() {
  const name = process.env.TALENT_WORKSPACE;
  if (
    !/^check-[0-9a-f-]{36}$/.test(name || "") ||
    process.env.TALENT_TEST_WORKSPACE !== name
  )
    throw new Error(
      "Run npm run test:browser to create an isolated test workspace.",
    );
  return connect();
}
