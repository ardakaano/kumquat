import os from "node:os";
import path from "node:path";
import { defineConfig } from "@playwright/test";

const baseURL = process.env.BASE_URL ?? "http://127.0.0.1:3000";

// Keep browser tests away from the developer's real .env keys and settings:
// they run the app with no provider keys (DEMO mode) and a throwaway env file.
const e2eEnvFile = path.join(os.tmpdir(), `kumquat-e2e-${process.pid}.env`);

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL, channel: "chrome", viewport: { width: 1280, height: 800 }, trace: "retain-on-failure", screenshot: "only-on-failure" },
  webServer: {
    command: "npm run dev",
    url: `${baseURL}/api/health`,
    reuseExistingServer: true,
    timeout: 120_000,
    env: {
      KUMQUAT_ENV_FILE: e2eEnvFile,
      ANTHROPIC_API_KEY: "",
      FAL_KEY: "",
      ELEVENLABS_API_KEY: "",
    },
  },
});
