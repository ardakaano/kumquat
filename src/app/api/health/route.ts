import os from "node:os";
import { handle, json } from "@/lib/api";
import { getSettings, getWorkerStatus } from "@/lib/db/repo";
import { DATA_DIR } from "@/lib/paths";
import { FFMPEG, FFPROBE, run } from "@/lib/media/ffmpeg";
import { keyStatus } from "@/lib/providers/types";
import { hasScriptKey } from "@/lib/providers/registry";
import { activeScriptModel } from "@/shared/llm-models";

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
  const settings = getSettings();
  const writingModel = activeScriptModel(settings);
  const writingReady = hasScriptKey(settings);
  return json({
    ok: Boolean(t.ffmpeg && t.ffprobe),
    node: process.version,
    platform: `${process.platform}/${process.arch}`,
    cpus: os.cpus().length,
    ffmpeg: t.ffmpeg,
    ffprobe: t.ffprobe,
    keys,
    anyKey: keys.anthropic || keys.openrouter || keys.fal || keys.elevenlabs,
    // Live generation needs fal.ai + ElevenLabs, plus any ready writing provider (a key, a local model or a custom provider).
    allKeys: keys.fal && keys.elevenlabs && writingReady,
    writing: {
      provider: writingModel.provider,
      providerLabel: writingModel.providerLabel,
      label: writingModel.label,
      ready: writingReady,
      keyName: writingModel.keyName,
      keyRequired: writingModel.keyRequired,
      configured: writingModel.configured,
    },
    worker: { alive: Boolean(w?.alive), running: w?.running ?? 0, pid: w?.pid ?? null },
    dataDir: DATA_DIR,
  });
});
