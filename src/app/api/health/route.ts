import os from "node:os";
import { handle, json } from "@/lib/api";
import { getWorkerStatus } from "@/lib/db/repo";
import { DATA_DIR } from "@/lib/paths";
import { FFMPEG, FFPROBE, run } from "@/lib/media/ffmpeg";
import { keyStatus } from "@/lib/providers/types";

let cached: { at: number; ffmpeg: string | null; ffprobe: string | null } | null = null;

async function tools() {
  if (cached && Date.now() - cached.at < 30000) return cached;
  const ver = async (cmd: string) => {
    try {
      const { stdout } = await run(cmd, ["-version"]);
      return stdout.split("\n")[0].replace(/^(ffmpeg|ffprobe) version /, "").split(" ")[0];
    } catch {
      return null;
    }
  };
  cached = { at: Date.now(), ffmpeg: await ver(FFMPEG), ffprobe: await ver(FFPROBE) };
  return cached;
}

export const GET = handle(async () => {
  const t = await tools();
  const w = getWorkerStatus();
  const keys = keyStatus();
  return json({
    ok: Boolean(t.ffmpeg && t.ffprobe),
    node: process.version,
    platform: `${process.platform}/${process.arch}`,
    cpus: os.cpus().length,
    ffmpeg: t.ffmpeg,
    ffprobe: t.ffprobe,
    keys,
    anyKey: keys.anthropic || keys.openrouter || keys.fal || keys.elevenlabs,
    allKeys: keys.fal && keys.elevenlabs && (keys.anthropic || keys.openrouter),
    worker: { alive: Boolean(w?.alive), running: w?.running ?? 0, pid: w?.pid ?? null },
    dataDir: DATA_DIR,
  });
});
