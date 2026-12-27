import os from "node:os";
import path from "node:path";
import { defineConfig } from "@playwright/test";

// Browser tests start their own dev server on a separate port with no provider keys (DEMO mode),
// a throwaway env file and a throwaway data folder. They never reuse the developer's running app
// on port 3000, so a live .env or open Kumquat window cannot leak into the tests.
// Set BASE_URL only when you intentionally want to test against an already-running server.
const externalBaseUrl = process.env.BASE_URL;
const e2ePort = process.env.E2E_PORT ?? "3100";
const baseURL = externalBaseUrl ?? `http://127.0.0.1:${e2ePort}`;
const e2eEnvFile = path.join(os.tmpdir(), `kumquat-e2e-${process.pid}.env`);
const e2eDataDir = path.join(os.tmpdir(), `kumquat-e2e-data-${process.pid}`);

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
    reuseExistingServer: Boolean(externalBaseUrl),
    timeout: 120_000,
    env: {
      PORT: e2ePort,
      NEXT_DIST_DIR: ".next-e2e",
      KUMQUAT_ENV_FILE: e2eEnvFile,
      KUMQUAT_DATA_DIR: e2eDataDir,
      ANTHROPIC_API_KEY: "",
      OPENROUTER_API_KEY: "",
      FAL_KEY: "",
      ELEVENLABS_API_KEY: "",
      TREG_TOKEN: "",
    },
  },
});
