import { defineConfig, devices } from "@playwright/test";

/** Local e2e against an already-running Next server (no webServer). */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000",
    timezoneId: "Asia/Taipei",
    // 每個案例結束時留一張截圖（test-results/，不進 git），給 .claude/skills/verify 用眼睛看。
    screenshot: "on",
    // 雲端環境已裝好 Chromium，指過去就不用另外下載。
    launchOptions: { executablePath: process.env.PW_CHROMIUM || undefined },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
