import fs from "node:fs";
import sharp from "sharp";
import { getAsset } from "../db/repo";
import { safeProjectPath } from "../paths";
import { mediaDurationMs, probe, volumeStats } from "../media/ffmpeg";
import { DIMENSIONS } from "@/shared/render";
import type { Format, Project, Scene, ValidationCheck, ValidationReport } from "@/shared/types";

export interface ValidateInput {
  videoPath: string;
  project: Project;
  scenes: Scene[];
  fps: number;
  expectedFrames: number;
  expectedDurationMs: number;
  format: Format;
  checkAssets?: boolean;
}

export const DURATION_TOLERANCE_MS = 250;

/** ffprobe-based acceptance checks on the finished MP4. */
export async function validateVideo(input: ValidateInput): Promise<ValidationReport> {
  const checks: ValidationCheck[] = [];
  const add = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });
  const dims = DIMENSIONS[input.format];

  if (!fs.existsSync(input.videoPath)) {
    add("file exists", false, "Rendered file is missing");
    return { ok: false, checks, ranAt: Date.now() };
  }
  add("file exists", true, `${(fs.statSync(input.videoPath).size / 1e6).toFixed(1)} MB`);

  const p = await probe(input.videoPath, { countFrames: true });
  const v = p.streams.find((s) => s.codec_type === "video");
  const a = p.streams.find((s) => s.codec_type === "audio");

  add("video stream is H.264", v?.codec_name === "h264", `codec ${v?.codec_name ?? "none"}${v?.profile ? ` (${v.profile})` : ""}`);
  add("pixel format is yuv420p", v?.pix_fmt === "yuv420p", `pix_fmt ${v?.pix_fmt ?? "n/a"}`);
  add(`resolution ${dims.width}×${dims.height}`, v?.width === dims.width && v?.height === dims.height, `${v?.width}×${v?.height}`);

  const [n, d] = (v?.r_frame_rate ?? "0/1").split("/").map(Number);
  const rate = d ? n / d : 0;
  add(`frame rate ${input.fps} fps`, Math.abs(rate - input.fps) < 0.01, `${rate.toFixed(3)} fps`);

  add("audio stream is AAC", a?.codec_name === "aac", `codec ${a?.codec_name ?? "none"}${a?.sample_rate ? ` @ ${a.sample_rate} Hz` : ""}`);

  const duration = Number(p.format.duration ?? 0) * 1000;
  const diff = Math.abs(duration - input.expectedDurationMs);
  add("duration matches narration", diff <= DURATION_TOLERANCE_MS, `${(duration / 1000).toFixed(2)}s vs ${(input.expectedDurationMs / 1000).toFixed(2)}s expected (±${DURATION_TOLERANCE_MS}ms)`);

  const frames = Number(v?.nb_read_frames ?? v?.nb_frames ?? 0);
  add("no missing frames", frames === input.expectedFrames, `${frames} frames decoded, ${input.expectedFrames} expected`);

  try {
    const vol = await volumeStats(input.videoPath);
    add("audio is not silent", vol.meanDb !== null && vol.meanDb > -50, `mean ${vol.meanDb ?? "-inf"} dB`);
    add("audio does not clip", vol.maxDb === null || vol.maxDb <= -0.1, `peak ${vol.maxDb ?? "-inf"} dB`);
  } catch (e) {
    add("audio level check", false, e instanceof Error ? e.message.slice(0, 160) : String(e));
  }

  if (input.checkAssets !== false) {
    const bad: string[] = [];
    for (const s of input.scenes) {
      const asset = s.imageAssetId ? getAsset(s.imageAssetId) : null;
      if (!asset) {
        bad.push(`scene ${s.idx + 1}: no image`);
        continue;
      }
      try {
        const file = safeProjectPath(input.project.id, asset.relPath);
        const meta = await sharp(file).metadata();
        if (!meta.width || !meta.height) bad.push(`scene ${s.idx + 1}: unreadable image`);
      } catch {
        bad.push(`scene ${s.idx + 1}: unreadable image`);
      }
    }
    add("all scene images readable", bad.length === 0, bad.length ? bad.join("; ") : `${input.scenes.length} images decoded`);
  }

  return { ok: checks.every((c) => c.ok), checks, ranAt: Date.now() };
}

export async function audioDurationOf(file: string) {
  return mediaDurationMs(file);
}
