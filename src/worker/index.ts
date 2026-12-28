import fs from "node:fs";
import path from "node:path";

for (const f of [".env", ".env.local"]) {
  const file = path.resolve(process.cwd(), f);
  if (fs.existsSync(file)) process.loadEnvFile(file);
}

async function main() {
  const { DATA_DIR, ensureDataDirs } = await import("../lib/paths");
  const { getDb } = await import("../lib/db");
  const { claimNextJob, countRunningJobs, getSettings, requeueInterruptedJobs, setWorkerStatus } = await import("../lib/db/repo");
  const { executeJob } = await import("../lib/pipeline/produce");
  // registers the database loader for user-added styles before any job resolves one
  await import("../lib/styles");
  const { envFilePath, readManagedEnvKeys } = await import("../lib/envfile");

  ensureDataDirs();
  const lock = path.join(DATA_DIR, "worker.pid");
  if (fs.existsSync(lock)) {
    const other = Number(fs.readFileSync(lock, "utf8"));
    try {
      process.kill(other, 0);
      console.error(`[worker] Another worker is already running (pid ${other}). Stop it first.`);
      process.exit(1);
    } catch {
      /* stale lock */
    }
  }
  fs.writeFileSync(lock, String(process.pid));

  const db = getDb();
  const resumed = requeueInterruptedJobs(db);
  if (resumed.length) console.log(`[worker] Re-queued ${resumed.length} interrupted job(s): ${resumed.map((j) => j.id).join(", ")}`);

  const startedAt = Date.now();
  let running = 0;
  let stopping = false;
  const beat = () => setWorkerStatus({ pid: process.pid, ts: Date.now(), running, startedAt }, db);
  beat();
  setInterval(beat, 3000);

  const shutdown = (sig: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`[worker] ${sig}: stopping. Running jobs stay marked as running and resume on the next start.`);
    fs.rmSync(lock, { force: true });
    process.exit(0);
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("exit", () => fs.rmSync(lock, { force: true }));

  console.log(`[worker] Ready (pid ${process.pid}). Data directory: ${DATA_DIR}`);

  // Keys saved in Settings are written to .env; pick them up without a restart.
  // This covers the core keys and the dynamic local/custom writing-provider keys.
  let envMtime = 0;
  const fromFile = new Set<string>();
  const syncEnv = () => {
    try {
      const file = envFilePath();
      const mtime = fs.statSync(file).mtimeMs;
      if (mtime === envMtime) return;
      envMtime = mtime;
      const keys = readManagedEnvKeys(file);
      for (const [k, v] of Object.entries(keys)) {
        process.env[k] = v;
        fromFile.add(k);
      }
      for (const k of [...fromFile]) {
        if (!(k in keys)) {
          delete process.env[k];
          fromFile.delete(k);
        }
      }
    } catch {
      /* no .env yet */
    }
  };
  syncEnv();

  const tick = async () => {
    if (stopping) return;
    syncEnv();
    const max = getSettings(db).limits.maxParallelJobs;
    while (running < max && countRunningJobs(db) < max) {
      const job = claimNextJob(db);
      if (!job) break;
      running++;
      console.log(`[worker] ▶ ${job.type} ${job.id} (project ${job.projectId})`);
      executeJob(job.id, db)
        .then((outcome) => console.log(`[worker] ■ ${job.id}: ${outcome}`))
        .catch((e) => console.error(`[worker] ✗ ${job.id} crashed:`, e))
        .finally(() => {
          running--;
        });
    }
  };
  setInterval(() => void tick(), 700);
}

main().catch((e) => {
  console.error("[worker] fatal:", e);
  process.exit(1);
});
