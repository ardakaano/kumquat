import fs from "node:fs";
import path from "node:path";
import {
  activeJobFor,
  createBatchRow,
  getAsset,
  getBatchRow,
  getProject,
  getSettings,
  getWorkerStatus,
  lastJobFor,
  listBatchRows,
  listProjects,
  listScenes,
  patchProject,
  requestCancel,
} from "./db/repo";
import { newId } from "./ids";
import { BATCHES_DIR, ensureDir, safeProjectPath } from "./paths";
import { fetchArticle } from "./importers/url";
import { keyStatus } from "./providers/types";
import { ApiError, approveScriptAndBuild, createDraft, draftScript, planGeneration, settingsWpm, startGeneration, toCard, updateProject } from "./projects";
import { parseBatchCsv, type BatchRow } from "@/shared/batch";
import { listAllStyles } from "./styles";
import { toCsv } from "@/shared/csv";
import { toCents } from "@/shared/costs";
import { countWords, segmentScript, slugify, spokenText } from "@/shared/script";
import { scriptTokensCostUsd } from "@/shared/llm-models";
import { imageCostPerImageUsd } from "@/shared/image-models";
import type { AppSettings, Language } from "@/shared/types";
import { isRunning } from "@/shared/state";

function defaultsFor(settings: AppSettings) {
  return { language: settings.defaults.language, style: settings.defaults.style, format: settings.defaults.format, captionStyle: settings.defaults.captionStyle, durationSeconds: settings.defaults.targetSeconds };
}

export interface PreviewRow extends BatchRow {
  effectiveDemo: boolean;
  scenes: number;
  estimateUsd: number;
  warnings: string[];
}

function estimateRow(row: BatchRow, settings: AppSettings, demo: boolean, imageUsd: number): PreviewRow {
  const wpm = settingsWpm(settings, row.language);
  const warnings: string[] = [];
  let scenes: number;
  let chars: number;
  if (row.mode === "script") {
    scenes = segmentScript(row.source, { language: row.language, wpm }).length;
    chars = spokenText(row.source).length;
  } else {
    scenes = Math.max(3, Math.round(row.durationSeconds / 5.2));
    chars = Math.round((row.durationSeconds / 60) * wpm * 6.2);
  }
  const p = settings.prices;
  let usd = 0;
  if (!demo) {
    usd += (chars / 1000) * p.voicePer1kCharsUsd + scenes * imageUsd;
    const inTok = row.mode === "script" ? scenes * 110 + 900 : 2500 + (row.mode === "topic" ? 4000 : 0);
    const outTok = row.mode === "script" ? scenes * 110 + 300 : Math.round((row.durationSeconds / 60) * wpm * 1.5) + 400;
    usd += scriptTokensCostUsd(inTok, outTok, settings);
    if (!row.voiceId && !settings.voice.defaultVoiceId[row.language]) warnings.push("No voice: set a default voice in Settings or a voice_id column.");
  }
  if (row.mode !== "script") warnings.push(row.mode === "topic" ? "Narration is drafted, then waits for your approval." : "Article is fetched and a narration draft waits for your approval.");
  return { ...row, effectiveDemo: demo, scenes, estimateUsd: Number(usd.toFixed(3)), warnings };
}

export function previewBatch(csv: string, opts: { demo?: boolean; imageModel?: string } = {}) {
  const settings = getSettings();
  const { rows, issues, columns } = parseBatchCsv(csv, defaultsFor(settings), listAllStyles().map((s) => ({ id: s.id, name: s.name })));
  const keys = keyStatus();
  const model = opts.imageModel?.trim() || settings.models.image;
  const imageUsd = imageCostPerImageUsd(model, settings.prices.imageUsd);
  const out = rows.map((r) => estimateRow(r, settings, r.demo ?? opts.demo ?? false, imageUsd));
  const total = Number(out.reduce((a, r) => a + r.estimateUsd, 0).toFixed(3));
  return {
    rows: out,
    issues,
    columns,
    totals: { rows: out.length, estimateUsd: total, demoRows: out.filter((r) => r.effectiveDemo).length },
    imageModel: model,
    imageUsd,
    ceilingUsd: settings.limits.maxBatchSpendUsd,
    suggestedMaxSpendCents: out.every((r) => r.effectiveDemo) ? 0 : Math.min(toCents(settings.limits.maxBatchSpendUsd), Math.max(50, toCents(total * 1.3))),
    maxParallel: settings.limits.maxParallelJobs,
    keys,
  };
}

export interface BatchResult {
  line: number;
  title: string;
  projectId: string | null;
  state: "queued" | "needs_review" | "blocked";
  message: string;
}

export async function createBatch(
  csv: string,
  opts: { name: string; demo: boolean; maxParallel: number; maxSpendCents: number | null; confirmed: boolean; voices: Partial<Record<Language, string>>; voiceLabels?: Partial<Record<Language, string>>; imageModel?: string },
) {
  const settings = getSettings();
  const preview = previewBatch(csv, { demo: opts.demo, imageModel: opts.imageModel });
  if (!preview.rows.length) throw new ApiError(400, preview.issues[0]?.message ?? "The CSV has no usable rows.", "empty_batch");
  if (preview.issues.some((i) => i.line === 1)) throw new ApiError(400, preview.issues[0].message, "bad_header");
  if (!opts.confirmed) throw new ApiError(400, "Confirm the language and the narration voice of every group before starting the batch.", "confirmation_required");
  const missingVoice = [...new Set(preview.rows.filter((r) => !r.voiceId && !opts.voices[r.language]).map((r) => r.language))];
  if (missingVoice.length) throw new ApiError(400, `Choose and confirm a narration voice for: ${missingVoice.map((l) => (l === "tr" ? "Türkçe" : "English")).join(", ")}.`, "voice_required");
  const allDemo = preview.rows.every((r) => r.effectiveDemo);
  if (!allDemo && !opts.imageModel?.trim()) throw new ApiError(400, "Choose the illustration model for this batch before starting it.", "image_model_required");
  if (!allDemo) {
    if (opts.maxSpendCents == null) throw new ApiError(400, "Set a maximum spend for the whole batch before starting.", "max_spend_required");
    if (opts.maxSpendCents < toCents(preview.totals.estimateUsd)) throw new ApiError(400, `Batch maximum (${opts.maxSpendCents}¢) is below the estimated total (${toCents(preview.totals.estimateUsd)}¢).`, "max_spend_low");
    if (opts.maxSpendCents > toCents(settings.limits.maxBatchSpendUsd)) throw new ApiError(400, `Batch maximum exceeds the ceiling of ${settings.limits.maxBatchSpendUsd} USD in Settings.`, "max_spend_ceiling");
  }
  const batch = createBatchRow({ id: newId("bat"), name: opts.name.trim().slice(0, 80) || "Untitled batch", maxParallel: Math.min(4, Math.max(1, opts.maxParallel)), maxSpendCents: allDemo ? 0 : opts.maxSpendCents, totalEstimateUsd: preview.totals.estimateUsd });
  const results: BatchResult[] = [];

  for (const row of preview.rows) {
    const base = { line: row.line, title: row.title };
    let projectId: string | null = null;
    try {
      const demo = row.effectiveDemo;
      const project = createDraft({
        mode: row.mode,
        title: row.title,
        language: row.language,
        style: row.style,
        format: row.format,
        targetSeconds: row.durationSeconds,
        demo,
        keepScript: row.mode === "script" ? (row.keepScript ?? true) : false,
        scriptText: row.mode === "script" ? row.source : undefined,
        source: row.mode === "topic" ? { topic: row.source } : row.mode === "url" ? { url: row.source } : undefined,
        options: {
          captionStyle: row.captionStyle,
          hookTitle: row.hookTitle,
          music: { enabled: row.music, assetId: null },
          voiceId: row.voiceId || opts.voices[row.language] || "",
          voiceLabel: row.voiceId ? "" : opts.voiceLabels?.[row.language] ?? "",
          languageConfirmed: true,
          voiceConfirmed: true,
          imageModel: demo ? "" : opts.imageModel?.trim() ?? "",
        },
        batchId: batch.id,
      });
      projectId = project.id;
      if (row.mode === "url") {
        const art = await fetchArticle(row.source);
        updateProject(project.id, { keepScript: false, source: { url: art.url, urlTitle: art.title, urlSummary: art.excerpt, extractedText: art.text, extractedWordCount: art.words, warnings: art.warnings } });
      }
      if (row.mode === "script") {
        await approveScriptAndBuild(project.id);
        const plan = planGeneration(project.id);
        startGeneration(project.id, demo ? 0 : plan.suggestedMaxSpendCents, batch.id);
        results.push({ ...base, projectId, state: "queued", message: "Queued" });
      } else {
        await draftScript(project.id);
        results.push({ ...base, projectId, state: "needs_review", message: "Narration drafted. Review and approve it before anything is generated." });
      }
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (projectId) patchProject(projectId, { error: message });
      results.push({ ...base, projectId, state: "blocked", message });
    }
  }
  return { batch, results };
}

export function listBatches() {
  return listBatchRows().map((b) => ({ ...b, projects: listProjects({ batchId: b.id }).length }));
}

export function getBatchDetail(id: string) {
  const batch = getBatchRow(id);
  if (!batch) throw new ApiError(404, "Batch not found");
  const projects = listProjects({ batchId: id }).map((p) => {
    const job = activeJobFor(p.id) ?? lastJobFor(p.id);
    const needsReview = ["draft", "script_ready", "awaiting_script_approval"].includes(p.status);
    const state: "complete" | "running" | "queued" | "failed" | "needs_review" =
      p.status === "complete" ? "complete" : job?.status === "queued" ? "queued" : isRunning(p.status) || job?.status === "running" ? "running" : needsReview ? "needs_review" : ["failed", "paused", "cancelled"].includes(p.status) ? "failed" : "queued";
    return {
      ...toCard(p),
      state,
      error: p.error,
      step: job?.status === "running" ? job.step : null,
      progress: p.status === "complete" ? 1 : job && job.status !== "failed" ? job.progress : 0,
      message: job?.message ?? null,
      scenes: listScenes(p.id).length,
    };
  });
  const count = (s: string) => projects.filter((p) => p.state === s).length;
  const estimate = projects.reduce((a, p) => a + (p.estimateUsd ?? 0), 0);
  const actual = projects.reduce((a, p) => a + (p.actualCostUsd ?? 0), 0);
  const exportDir = path.join(BATCHES_DIR, id);
  return {
    batch,
    projects,
    counts: { total: projects.length, complete: count("complete"), running: count("running"), queued: count("queued"), failed: count("failed"), needsReview: count("needs_review") },
    progress: projects.length ? projects.reduce((a, p) => a + p.progress, 0) / projects.length : 0,
    totals: { estimateUsd: Number(estimate.toFixed(3)), actualUsd: Number(actual.toFixed(3)) },
    exportDir: fs.existsSync(path.join(exportDir, "batch-manifest.json")) ? exportDir : null,
    worker: { alive: Boolean(getWorkerStatus()?.alive) },
  };
}

export function retryFailed(batchId: string) {
  if (!getBatchRow(batchId)) throw new ApiError(404, "Batch not found");
  const out: { projectId: string; ok: boolean; message: string }[] = [];
  for (const p of listProjects({ batchId })) {
    if (!["failed", "paused", "cancelled"].includes(p.status) || activeJobFor(p.id)) continue;
    try {
      const plan = planGeneration(p.id);
      startGeneration(p.id, p.demo ? 0 : p.options.maxSpendCents ?? plan.suggestedMaxSpendCents, batchId);
      out.push({ projectId: p.id, ok: true, message: "Re-queued. Finished steps are reused." });
    } catch (e) {
      out.push({ projectId: p.id, ok: false, message: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}

export function cancelBatch(batchId: string) {
  let n = 0;
  for (const p of listProjects({ batchId })) {
    const job = activeJobFor(p.id);
    if (job) {
      requestCancel(job.id);
      n++;
    }
  }
  return n;
}

export function exportBatch(batchId: string) {
  const batch = getBatchRow(batchId);
  if (!batch) throw new ApiError(404, "Batch not found");
  const dir = ensureDir(path.join(BATCHES_DIR, batchId));
  const rows: (string | number | null)[][] = [["title", "status", "language", "style", "duration_s", "cost_usd", "folder", "error"]];
  const manifest: Record<string, unknown>[] = [];
  let exported = 0;
  for (const p of listProjects({ batchId })) {
    const full = getProject(p.id)!;
    let folder = "";
    if (full.render && full.status === "complete") {
      folder = `${slugify(full.title, 36)}-${full.id.slice(-4)}`;
      const target = ensureDir(path.join(dir, folder));
      const copy = (assetId: string | null, name: string) => {
        const a = assetId ? getAsset(assetId) : null;
        if (a && fs.existsSync(safeProjectPath(full.id, a.relPath))) fs.copyFileSync(safeProjectPath(full.id, a.relPath), path.join(target, name));
      };
      copy(full.render.videoAssetId, "video.mp4");
      copy(full.render.srtAssetId, "captions.srt");
      copy(full.render.narrationAssetId, `narration${path.extname(getAsset(full.render.narrationAssetId ?? "")?.relPath ?? ".mp3")}`);
      copy(full.render.manifestAssetId, "manifest.json");
      exported++;
    }
    const cost = full.demo ? 0 : full.costs.actual?.totalUsd ?? null;
    rows.push([full.title, full.status, full.language, full.style, full.finalDurationMs ? Math.round(full.finalDurationMs / 1000) : null, cost, folder, full.error]);
    manifest.push({ projectId: full.id, title: full.title, status: full.status, folder, costUsd: cost, costBasis: full.demo ? "demo (no paid calls)" : "provider usage × Settings prices", error: full.error });
  }
  fs.writeFileSync(path.join(dir, "summary.csv"), toCsv(rows));
  fs.writeFileSync(path.join(dir, "batch-manifest.json"), JSON.stringify({ batch, exportedAt: new Date().toISOString(), projects: manifest }, null, 2));
  return { dir, exported, total: rows.length - 1 };
}
