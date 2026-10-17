import os from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";

const dataDir = path.join(os.tmpdir(), `frameflow-vitest-${process.pid}`);

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    env: { FRAMEFLOW_DATA_DIR: dataDir, FRAMEFLOW_ENV_FILE: path.join(dataDir, "test.env"), ANTHROPIC_API_KEY: "", FAL_KEY: "", ELEVENLABS_API_KEY: "" },
    pool: "forks",
    fileParallelism: false,
  },
});
