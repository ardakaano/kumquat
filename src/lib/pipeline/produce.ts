import fs from "node:fs";
import path from "node:path";
import { getDb, type DB } from "../db";
import {
  addAsset,
  batchSpentCents,
  deleteAsset,
  getAsset,
  getBatchRow,
  getProject,
  listAssets,
  patchJob,
  patchProject,
  upsertJobStep,
} from "../db/repo";
import { safeProjectPath, ensureProjectDirs } from "../paths";
import { redact } from "../providers/types";
import { FFMPEG, run, synthAmbientBed } from "../media/ffmpeg";
import { rebuildActualCosts } from "../costs";
import { BudgetError, CancelledError, createJobContext, type JobContext } from "./context";
import { ensureAudio } from "./audio";
import { ensureSceneImages } from "./visuals";
import { validateVideo } from "./validate";
import { writeExports } from "./export";
import { fileExists } from "./util";
import { msToFrames, renderHashFor } from "@/shared/render";
import type { ProjectStatus, RenderInfo } from "@/shared/types";

type StepName = "audio" | "visuals" | "assemble" | "render" | "validate" | "export";

async function step<T>(ctx: JobContext, name: StepName, status: ProjectStatus, fn: () => Promise<T>, describe?: (r: T) => string): Promise<T> {
  ctx.checkpoint();
  upsertJobStep(ctx.job.id, name, { status: "running", bumpAttempt: true, error: null }, ctx.db);
  ctx.setStatus(status);
  ctx.progress(name, 0, `Starting ${name}`);
  ctx.log("info", `▶ ${name}`);
  try {
    const result = await fn();
    const detail = describe?.(result) ?? null;
    upsertJobStep(ctx.job.id, name, { status: detail?.startsWith("reused") ? "skipped" : "done", detail }, ctx.db);
    ctx.log("info", `✓ ${name}${detail ? ` — ${detail}` : ""}`);
    return result;
  } catch (e) {
    if (e instanceof CancelledError) upsertJobStep(ctx.job.id, name, { status: "pending", detail: "cancelled" }, ctx.db);
    else upsertJobStep(ctx.job.id, name, { status: "failed", error: redact(e instanceof Error ? e.message : String(e)).slice(0, 600) }, ctx.db);
    throw e;
  }
}

async function ensureMusic(ctx: JobContext) {
  const project = ctx.project();
  if (!project.options.music.enabled) return;
  const existing = project.options.music.assetId ? getAsset(project.options.music.assetId, ctx.db) : null;
  if (existing && fileExists(safeProjectPath(project.id, existing.relPath))) return;
  if (!project.demo) {
    ctx.log("warn", "Music is enabled but no royalty-safe track was uploaded; rendering without music.");
    patchProject(project.id, { options: { ...project.options, music: { enabled: false, assetId: null } } }, ctx.db);
    return;
  }
  const rel = "uploads/demo-ambient-bed.wav";
  const seconds = (project.audio?.durationMs ?? 45000) / 1000;
  await synthAmbientBed(safeProjectPath(project.id, rel), seconds, ctx.signal);
  const asset = addAsset({ projectId: project.id, kind: "music", relPath: rel, mime: "audio/wav", bytes: fs.statSync(safeProjectPath(project.id, rel)).size, meta: { synthetic: true, note: "DEMO ambient bed generated locally with FFmpeg" } }, ctx.db);
  patchProject(project.id, { options: { ...project.options, music: { enabled: true, assetId: asset.id } } }, ctx.db);
}

async function extractThumbnail(ctx: JobContext, video: string) {
  const project = ctx.project();
  const rel = "exports/thumbnail.jpg";
  try {
    await run(FFMPEG, ["-y", "-v", "error", "-ss", "1.0", "-i", video, "-frames:v", "1", "-vf", "scale=540:-2", "-q:v", "3", safeProjectPath(project.id, rel)], { signal: ctx.signal });
  } catch {
    return;
  }
  for (const old of listAssets(project.id, "thumbnail", ctx.db)) deleteAsset(old.id, ctx.db);
  const asset = addAsset({ projectId: project.id, kind: "thumbnail", relPath: rel, mime: "image/jpeg", bytes: fs.statSync(safeProjectPath(project.id, rel)).size }, ctx.db);
  patchProject(project.id, { thumbnailAssetId: asset.id }, ctx.db);
}

export class ValidationFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationFailedError";
  }
}

async function produce(ctx: JobContext) {
  const settings = ctx.settings;

  await step(ctx, "audio", "generating_audio", () => ensureAudio(ctx), (r) => (r.reused ? "reused existing narration" : `narration ${(r.info.durationMs / 1000).toFixed(1)}s · timing ${r.info.timingSource}`));

  await step(
    ctx,
    "visuals",
    "generating_visuals",
    () => ensureSceneImages(ctx),
    (r) => (r.generated === 0 ? "reused all scene images" : `${r.generated} generated, ${r.reused} reused`),
  );

  await step(ctx, "assemble", "assembling", async () => {
    await ensureMusic(ctx);
    const scenes = ctx.scenes();
    const project = ctx.project();
    const missing = scenes.filter((s) => !s.imageAssetId);
    if (missing.length) throw new Error(`Scenes without images: ${missing.map((s) => s.idx + 1).join(", ")}`);
    const total = scenes.reduce((a, s) => a + s.durationMs, 0);
    const audioMs = project.audio?.durationMs ?? 0;
    if (Math.abs(total - audioMs) > 40) throw new Error(`Scene timeline (${total}ms) does not match narration (${audioMs}ms). Re-run audio.`);
    return scenes.length;
  }, (n) => `${n} scenes ready`);

  const renderStage = async () =>
    step(ctx, "render", "rendering", async () => {
      const project = ctx.project();
      const scenes = ctx.scenes();
      const hash = renderHashFor(project, scenes, settings);
      const existing = project.render && project.render.hash === hash ? getAsset(project.render.videoAssetId, ctx.db) : null;
      if (existing && fileExists(safeProjectPath(project.id, existing.relPath))) return { reused: true as const, rel: existing.relPath, hash };
      const rel = `render/video-${hash.slice(0, 8)}.mp4`;
      const { renderWithRemotion } = await import("./render");
      await renderWithRemotion(ctx, safeProjectPath(project.id, rel));
      return { reused: false as const, rel, hash };
    }, (r) => (r.reused ? "reused existing render" : `rendered ${path.basename(r.rel)}`));

  let rendered = await renderStage();

  const validateStage = async (r: typeof rendered) =>
    step(ctx, "validate", "validating", async () => {
      const project = ctx.project();
      const scenes = ctx.scenes();
      const fps = settings.output.fps;
      const durationMs = project.audio!.durationMs;
      const expectedFrames = scenes.reduce((a, s) => a + s.durationMs, 0) > 0 ? msToFrames(scenes.reduce((a, s) => a + s.durationMs, 0), fps) : 0;
      const report = await validateVideo({
        videoPath: safeProjectPath(project.id, r.rel),
        project,
        scenes,
        fps,
        expectedFrames,
        expectedDurationMs: durationMs,
        format: project.format,
      });
      return { report, expectedFrames };
    }, (v) => (v.report.ok ? `${v.report.checks.length} checks passed` : `${v.report.checks.filter((c) => !c.ok).length} check(s) failed`));

  let validation = await validateStage(rendered);
  if (!validation.report.ok) {
    ctx.log("warn", `Validation failed (${validation.report.checks.filter((c) => !c.ok).map((c) => c.name).join(", ")}). Retrying the render stage once.`);
    const project = ctx.project();
    const old = project.render ? getAsset(project.render.videoAssetId, ctx.db) : null;
    if (old) fs.rmSync(safeProjectPath(project.id, old.relPath), { force: true });
    fs.rmSync(safeProjectPath(project.id, rendered.rel), { force: true });
    patchProject(project.id, { render: null }, ctx.db);
    rendered = await renderStage();
    validation = await validateStage(rendered);
  }

  await step(ctx, "export", "validating", async () => {
    const project = ctx.project();
    const scenes = ctx.scenes();
    const videoRel = rendered.rel;
    const videoFile = safeProjectPath(project.id, videoRel);
    for (const old of listAssets(project.id, "video", ctx.db)) {
      if (old.relPath !== videoRel) {
        deleteAsset(old.id, ctx.db);
        fs.rmSync(safeProjectPath(project.id, old.relPath), { force: true });
      }
    }
    const existingVideo = listAssets(project.id, "video", ctx.db).find((a) => a.relPath === videoRel);
    const video =
      existingVideo ??
      addAsset({ projectId: project.id, kind: "video", relPath: videoRel, mime: "video/mp4", bytes: fs.statSync(videoFile).size, meta: { hash: rendered.hash, validated: validation.report.ok } }, ctx.db);

    // Persist the render record first so exports (manifest) reflect it.
    const info: RenderInfo = {
      videoAssetId: video.id,
      srtAssetId: null,
      manifestAssetId: null,
      narrationAssetId: null,
      hash: rendered.hash,
      renderedAt: Date.now(),
      durationMs: project.audio!.durationMs,
      width: project.format === "9:16" ? 1080 : 1920,
      height: project.format === "9:16" ? 1920 : 1080,
      fps: settings.output.fps,
      sizeBytes: fs.statSync(videoFile).size,
      validation: validation.report,
    };
    patchProject(project.id, { render: info }, ctx.db);
    const refreshed = ctx.project();
    const files = await writeExports(refreshed, scenes, ctx.signal);
    patchProject(project.id, { render: { ...info, ...files } }, ctx.db);
    await extractThumbnail(ctx, videoFile);
    rebuildActualCosts(project.id, ctx.db);
    return files;
  }, () => "SRT, manifest and narration exported");

  if (!validation.report.ok) {
    const failed = validation.report.checks.filter((c) => !c.ok).map((c) => `${c.name} (${c.detail})`);
    throw new ValidationFailedError(`The render did not pass validation: ${failed.join("; ")}`);
  }
}

async function regenerateScenes(ctx: JobContext) {
  const ids = (ctx.job.payload.sceneIds as string[] | undefined) ?? [];
  await step(ctx, "visuals", "generating_visuals", () => ensureSceneImages(ctx, { sceneIds: ids }), (r) => `${r.generated} regenerated, ${r.reused} unchanged`);
  ctx.setStatus("storyboard_ready");
}

export async function executeJob(jobId: string, db: DB = getDb()): Promise<"succeeded" | "failed" | "cancelled"> {
  const ctx = createJobContext(jobId, db);
  const job = ctx.job;
  try {
    ensureProjectDirs(job.projectId);
    if (job.batchId && job.type === "produce" && (job.maxSpendCents ?? 0) > 0) {
      const batch = getBatchRow(job.batchId, db);
      if (batch?.maxSpendCents != null) {
        const spent = batchSpentCents(job.batchId, job.id, db);
        const estimate = Number(job.payload.estimateUsd ?? 0) * 100;
        if (spent + estimate > batch.maxSpendCents) {
          throw new BudgetError(`Batch spend ceiling reached: ${(spent / 100).toFixed(2)} USD already used, this video needs about ${(estimate / 100).toFixed(2)} more, ceiling ${(batch.maxSpendCents / 100).toFixed(2)} USD. Raise it and retry.`, spent, batch.maxSpendCents);
        }
      }
    }
    patchJob(jobId, { status: "running", error: null, message: "Started" }, db);
    ctx.log("info", `Job ${job.type} started (attempt ${job.attempts})`);
    if (job.type === "regenerate_scene") await regenerateScenes(ctx);
    else await produce(ctx);
    patchJob(jobId, { status: "succeeded", progress: 1, step: "done", message: "Complete", finishedAt: Date.now() }, db);
    if (job.type !== "regenerate_scene") patchProject(job.projectId, { status: "complete", error: null }, db);
    ctx.log("info", "Job finished");
    return "succeeded";
  } catch (e) {
    const message = redact(e instanceof Error ? e.message : String(e));
    if (e instanceof CancelledError || ctx.signal.aborted) {
      patchJob(jobId, { status: "cancelled", message: "Cancelled", finishedAt: Date.now() }, db);
      if (getProject(job.projectId, db)) patchProject(job.projectId, { status: job.type === "regenerate_scene" ? "storyboard_ready" : "cancelled", error: null }, db);
      ctx.log("warn", "Job cancelled. Finished work is kept and will be reused on resume.");
      return "cancelled";
    }
    if (e instanceof BudgetError) {
      patchJob(jobId, { status: "failed", error: message, message: "Paused at the spend ceiling", finishedAt: Date.now() }, db);
      if (getProject(job.projectId, db)) patchProject(job.projectId, { status: "paused", error: message }, db);
      ctx.log("error", message);
      return "failed";
    }
    patchJob(jobId, { status: "failed", error: message, message: "Failed", finishedAt: Date.now() }, db);
    if (getProject(job.projectId, db)) patchProject(job.projectId, { status: job.type === "regenerate_scene" ? "storyboard_ready" : "failed", error: message }, db);
    ctx.log("error", message);
    return "failed";
  } finally {
    ctx.dispose();
  }
}
