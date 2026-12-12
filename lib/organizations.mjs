import { readFileSync } from "node:fs";
import path from "node:path";
import { Problem, connect } from "./store.mjs";

// Operators explicitly publish these local organization labels on the sign-in page.
export function organizations() {
  const base = process.env.TALENT_WORKSPACE || "local";
  let profiles;
  try {
    profiles = JSON.parse(
      readFileSync(path.join("data", base, "organizations.json"), "utf8"),
    );
  } catch (e) {
    if (e.code === "ENOENT") return [];
    throw e;
  }
  const valid = /^[a-zA-Z0-9_-]+$/;
  if (
    !Array.isArray(profiles) ||
    !profiles.length ||
    profiles.some(
      (p) =>
        !p ||
        typeof p.id !== "string" ||
        !valid.test(p.id) ||
        typeof p.workspace !== "string" ||
        !valid.test(p.workspace) ||
        typeof p.name !== "string" ||
        !p.name.trim(),
    ) ||
    ["id", "workspace"].some(
      (key) =>
        new Set(profiles.map((p) => p[key].toLowerCase())).size !==
        profiles.length,
    )
  )
    throw new Error("Invalid organization registry");
  return profiles;
}
export function organizationSession(id) {
  const profiles = organizations();
  if (!profiles.length && !id)
    return { db: connect(), cookie: "talent_session" };
  if (profiles.length > 1 && !id) throw new Problem(400, "請選擇機構。");
  const profile = id ? profiles.find((p) => p.id === id) : profiles[0];
  if (!profile) throw new Problem(404, "找不到這個機構。");
  return {
    db: connect(path.resolve("data", profile.workspace, "portfolio.sqlite")),
    cookie: "talent_org_" + profile.id,
  };
}
