import { defineConfig } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";
export default defineConfig({
  testDir: ".",
  testMatch: "**/*.browser.mjs",
  workers: 1,
  outputDir: join(
    tmpdir(),
    process.env.TALENT_WORKSPACE || "talent-browser-check",
  ),
  use: {
    baseURL: process.env.TALENT_TEST_URL,
    storageState: {
      cookies: [
        {
          name: "talent_language",
          value: "zh-HK",
          domain: "127.0.0.1",
          path: "/",
          expires: -1,
          httpOnly: false,
          secure: false,
          sameSite: "Lax",
        },
      ],
      origins: [],
    },
    timezoneId: "Asia/Hong_Kong",
    viewport: { width: 1360, height: 900 },
  },
});
