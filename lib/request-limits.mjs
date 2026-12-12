import path from "node:path";
import { hash, Problem, requireThat as check } from "./store.mjs";

const minute = 60_000;
const maxWorkspaces = 128;
const loginBurst = 20;
const loginRefillMs = 500;
const loginCooldown = "登入嘗試過於頻密。請稍後再試。";
const assistantCooldown = "工作區的 AI 請求已達上限。請稍後再試。";

// Use the database selected by the server, independent of client headers,
// session rotation, account naming, model and provider.
export function requestWorkspace(db) {
  return db.memory ? db : path.resolve(db.name);
}

export function createRequestLimits(clock = () => performance.now()) {
  const workspaces = new Map();
  function current(workspace, now, message) {
    for (const [id, state] of workspaces) {
      if (!state.active.size && state.lastUse <= now - minute)
        workspaces.delete(id);
    }
    let state = workspaces.get(workspace);
    if (!state) {
      // Never evict an active request or an unexpired limit to accept another.
      check(workspaces.size < maxWorkspaces, message, 429);
      state = {
        credits: loginBurst,
        replenished: now,
        failures: [],
        starts: [],
        active: new Set(),
      };
      workspaces.set(workspace, state);
    }
    state.lastUse = now;
    return state;
  }

  function signIn(workspace, account, authenticate) {
    const now = clock();
    const state = current(workspace, now, loginCooldown);
    state.credits = Math.min(
      loginBurst,
      state.credits + (now - state.replenished) / loginRefillMs,
    );
    state.replenished = now;
    check(state.credits >= 1, loginCooldown, 429);
    const key = hash(account);
    // At most 20 burst + 120 replenished attempts in a rolling minute.
    // Keep only recent failure times and fixed-size account digests.
    state.failures = state.failures.filter((row) => row.at > now - minute);
    check(
      state.failures.filter((row) => row.key === key).length < 5,
      loginCooldown,
      429,
    );
    state.credits--;
    try {
      const token = authenticate();
      state.failures = state.failures.filter((row) => row.key !== key);
      return token;
    } catch (error) {
      if (error instanceof Problem && error.status === 401)
        state.failures.push({ key, at: now });
      throw error;
    }
  }

  function startInference(workspace, token) {
    const now = clock();
    const state = current(workspace, now, assistantCooldown);
    check(!state.active.has(token), "這項要求正在處理中。");
    state.starts = state.starts.filter((at) => at > now - minute);
    check(
      state.active.size < 2 && state.starts.length < 16,
      assistantCooldown,
      429,
    );
    state.starts.push(now);
    state.active.add(token);
    // A failed or cancelled request can still incur provider costs. Release
    // concurrency in finally without refunding a start.
    return () => state.active.delete(token);
  }

  return { signIn, startInference };
}

export const requestLimits = createRequestLimits();
