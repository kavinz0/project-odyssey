import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

/**
 * Browser tests against a production build with its own API and an empty temporary database.
 * Every test runs in a new browser context, which gets its own workspace, so tests do not see each other's runs.
 *
 *   npx playwright install chromium     once
 *   npm run e2e
 *
 * PLAYWRIGHT_CHROMIUM may point to another Chromium or Chrome executable.
 * PLAYWRIGHT_SOFTWARE_GL=1 draws the 3D view without the graphics card, as the machines on GitHub do.
 */
const software = process.platform !== "darwin" || !!process.env.PLAYWRIGHT_SOFTWARE_GL;
const WEB = 3111;
const API = 8111;
const db = join(tmpdir(), `odyssey-e2e-${process.pid}.db`);

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  // Drawing in software keeps every processor core busy, so those runs go one at a time and wait longer.
  workers: software ? 1 : 3,
  timeout: software ? 150_000 : 45_000,
  expect: { timeout: software ? 30_000 : 10_000 },
  retries: process.env.CI ? 1 : 0,
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${WEB}`,
    trace: "retain-on-failure",
    viewport: { width: 1440, height: 900 },
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined,
      args: software ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] : ["--use-angle=metal", "--ignore-gpu-blocklist"],
    },
  },
  projects: [
    { name: "desktop", testIgnore: /phone/ },
    { name: "phone", testMatch: /phone/, use: { ...devices["Pixel 7"] } },
  ],
  // For repeated runs, start both servers by hand with these settings; they are then used as they are.
  webServer: [
    {
      command: `uv run uvicorn odyssey_api.main:app --port ${API} --timeout-keep-alive 75`,
      cwd: "..",
      url: `http://127.0.0.1:${API}/api/health`,
      reuseExistingServer: !process.env.CI,
      env: { DATABASE_URL: `sqlite:///${db}`, ODYSSEY_KEEP_DAYS: "30" },
    },
    {
      command: `npx next build && npx next start --hostname 127.0.0.1 --port ${WEB}`,
      url: `http://localhost:${WEB}`,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
      env: { ODYSSEY_DIST_DIR: ".next-e2e", ODYSSEY_API_URL: `http://127.0.0.1:${API}`, NEXT_PUBLIC_ODYSSEY_SHARED: "1" },
    },
  ],
});
