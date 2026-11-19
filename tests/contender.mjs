import { parentPort, workerData } from "node:worker_threads";
import { connect } from "../lib/store.mjs";
import { command } from "../lib/commands.mjs";
const db = connect(workerData.file);
parentPort.postMessage("ready");
parentPort.once("message", () => {
  try {
    parentPort.postMessage({
      ok: true,
      result: command(db, workerData.actor, workerData.command),
    });
  } catch (e) {
    parentPort.postMessage({ ok: false, status: e.status, message: e.message });
  } finally {
    db.close();
  }
});
