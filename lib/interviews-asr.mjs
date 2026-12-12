import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Problem, requireThat as check } from "./store.mjs";

function engine() {
  const dir =
    process.env.TALENT_ASR_HOME ||
    join(homedir(), ".local", "share", "talent-os-community", "asr");
  const python = join(
    dir,
    "venv",
    process.platform === "win32" ? "Scripts/python.exe" : "bin/python",
  );
  const models = join(dir, "qwen3-asr-0.6b");
  const script = join(process.cwd(), "scripts", "interviews-asr.py");
  const ready = [
    python,
    script,
    join(dir, "segmentation.onnx"),
    join(dir, "speaker.onnx"),
    ...[
      "conv_frontend.onnx",
      "encoder.int8.onnx",
      "decoder.int8.onnx",
      "tokenizer/vocab.json",
      "tokenizer/merges.txt",
      "tokenizer/tokenizer_config.json",
    ].map((file) => join(models, file)),
  ].every(existsSync);
  return { dir, python, script, ready };
}

export function asrStatus() {
  return { ready: engine().ready, provider: "Qwen3-ASR-0.6B · 本機" };
}

// Keep recordings off disk outside the workspace. Run one inference at a time
// on the local machine. Never invoke a shell or accept a client-provided URL.
let busy = false;
export async function transcribeAudio(
  { bytes, mime, speakerCount = 0 },
  revalidate,
) {
  check(
    Number.isInteger(speakerCount) && speakerCount >= 0 && speakerCount <= 100,
    "發言人數請選自動，或輸入 1 至 100 的整數。",
    422,
  );
  const { python, script, dir, ready } = engine();
  check(ready, "本機轉錄尚未安裝。可先人手記錄，再請管理員安裝轉錄模型。", 503);
  check(!busy, "本機正處理其他錄音，請稍後再試。", 503);
  busy = true;
  try {
    const result = await new Promise((resolve, reject) => {
      let monitor, accessError;
      const child = execFile(
        /* turbopackIgnore: true */ python,
        ["-I", script, dir, mime, String(speakerCount)],
        {
          timeout: 30 * 60 * 1000,
          maxBuffer: 16 * 1024 * 1024,
          windowsHide: true,
          env: {
            ...(process.platform === "win32"
              ? { SystemRoot: process.env.SystemRoot }
              : {}),
            HF_HUB_OFFLINE: "1",
            OMP_NUM_THREADS: "4",
            OPENBLAS_NUM_THREADS: "1",
          },
        },
        (err, stdout) => {
          clearInterval(monitor);
          if (accessError) return reject(accessError);
          if (err)
            return reject(
              new Problem(
                503,
                err.code === 2
                  ? "無法解碼這段錄音。請檢查檔案或上載其他格式。"
                  : err.code === 3
                    ? "未能辨識說話內容。請檢查音量，或人手記錄。"
                    : "本機轉錄未完成。錄音已保留，可稍後重試。",
              ),
            );
          try {
            resolve(JSON.parse(stdout));
          } catch {
            reject(new Problem(503, "未能讀取本機轉錄結果。請再試一次。"));
          }
        },
      );
      // A different manager may withdraw consent while a long interview is
      // processing. Stop that local worker and discard any partial result.
      if (revalidate)
        monitor = setInterval(() => {
          try {
            revalidate();
          } catch (e) {
            accessError = e;
            clearInterval(monitor);
            child.kill();
          }
        }, 500);
      // A decoder that rejects a file early can close stdin before the write.
      child.stdin.on("error", () => {});
      child.stdin.end(bytes);
    });
    return { provider: asrStatus().provider, segments: result.segments };
  } finally {
    busy = false;
  }
}
