import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const port = process.env.PORT ?? "3000";
const killPid = (pid, label) => {
  try {
    process.kill(pid, "SIGTERM");
    console.log(`Stopped ${label} (pid ${pid})`);
  } catch {
    /* already gone */
  }
};

try {
  const out = execSync(`lsof -nP -tiTCP:${port} -sTCP:LISTEN`, { encoding: "utf8" }).trim();
  for (const pid of out.split("\n").filter(Boolean)) killPid(Number(pid), `web on :${port}`);
} catch {
  console.log(`Nothing is listening on :${port}`);
}
const lock = path.resolve(process.cwd(), process.env.FRAMEFLOW_DATA_DIR ?? "data", "worker.pid");
if (fs.existsSync(lock)) killPid(Number(fs.readFileSync(lock, "utf8")), "worker");
