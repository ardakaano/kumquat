import fs from "node:fs";
import { z } from "zod";
import { body, handle, json, type Ctx } from "@/lib/api";
import {
  ApiError,
  acceptRewrite,
  approveScriptAndBuild,
  cancelActiveJob,
  draftScript,
  getBundle,
  planGeneration,
  proposeRewrite,
  regenerateScene,
  requestScriptApproval,
  restoreScript,
  startGeneration,
  updateProject,
} from "@/lib/projects";
import { addAsset, deleteAsset, getAsset, getProject, getSettings, listAssets, patchProject } from "@/lib/db/repo";
import { buildProjectZip } from "@/lib/pipeline/export";
import { transcribeAudioFile } from "@/lib/pipeline/audio";
import { buildStoryboard } from "@/lib/pipeline/storyboard";
import { safeProjectPath } from "@/lib/paths";
import { redact } from "@/lib/providers/types";
import { nudgeWord } from "@/shared/timing";
import { ClaimSchema } from "@/shared/types";

type P = Ctx<{ id: string }>;

const Action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("request_script_approval") }),
  z.object({ action: z.literal("draft_script") }),
  z.object({ action: z.literal("approve_script") }),
  z.object({ action: z.literal("rebuild_storyboard") }),
  z.object({ action: z.literal("plan_generation") }),
  z.object({ action: z.literal("generate"), maxSpendCents: z.number().int().min(0).nullable().optional() }),
  z.object({ action: z.literal("resume"), maxSpendCents: z.number().int().min(0).nullable().optional() }),
  z.object({ action: z.literal("cancel") }),
  z.object({ action: z.literal("regenerate_scene"), sceneId: z.string(), maxSpendCents: z.number().int().min(0).nullable().optional() }),
  z.object({ action: z.literal("propose_rewrite"), mode: z.enum(["polish", "fit"]), targetSeconds: z.number().min(10).max(300).optional() }),
  z.object({ action: z.literal("accept_rewrite"), text: z.string().min(1).max(60000), label: z.string().max(80) }),
  z.object({ action: z.literal("restore_script"), versionId: z.string() }),
  z.object({ action: z.literal("preserve_verbatim") }),
  z.object({ action: z.literal("build_zip") }),
  z.object({ action: z.literal("nudge_word"), index: z.number().int().min(0), startMs: z.number().optional(), endMs: z.number().optional() }),
  z.object({ action: z.literal("set_claims"), claims: z.array(ClaimSchema) }),
  z.object({ action: z.literal("transcribe") }),
  z.object({ action: z.literal("use_transcript"), text: z.string().min(1).max(60000) }),
]);

export const POST = handle(async (req, { params }: P) => {
  const { id } = await params;
  const a = await body(req, Action);
  const project = getProject(id);
  if (!project) throw new ApiError(404, "Project not found");

  switch (a.action) {
    case "request_script_approval":
      requestScriptApproval(id);
      return json(getBundle(id));
    case "draft_script": {
      const out = await draftScript(id);
      return json({ ...getBundle(id), draft: { provider: out.provider, aiAssisted: out.aiAssisted } });
    }
    case "approve_script": {
      const out = await approveScriptAndBuild(id);
      return json({ ...getBundle(id), storyboard: { directedBy: out.directedBy, warnings: out.warnings, reused: out.reused, created: out.created } });
    }
    case "rebuild_storyboard": {
      const out = await buildStoryboard(id);
      return json({ ...getBundle(id), storyboard: { directedBy: out.directedBy, warnings: out.warnings, reused: out.reused, created: out.created } });
    }
    case "plan_generation":
      return json(planGeneration(id));
    case "generate":
    case "resume": {
      const job = startGeneration(id, a.maxSpendCents ?? null);
      return json({ ...getBundle(id), jobId: job.id }, 202);
    }
    case "cancel":
      cancelActiveJob(id);
      return json(getBundle(id));
    case "regenerate_scene": {
      const job = regenerateScene(id, a.sceneId, a.maxSpendCents ?? null);
      return json({ ...getBundle(id), jobId: job.id }, 202);
    }
    case "propose_rewrite":
      return json(await proposeRewrite(id, a.mode, a.targetSeconds));
    case "accept_rewrite":
      acceptRewrite(id, a.text, a.label);
      return json(getBundle(id));
    case "restore_script":
      restoreScript(id, a.versionId);
      return json(getBundle(id));
    case "preserve_verbatim":
      restoreScript(id, "original");
      return json(getBundle(id));
    case "build_zip": {
      const rel = await buildProjectZip(project);
      for (const old of listAssets(id, "zip")) deleteAsset(old.id);
      const asset = addAsset({ projectId: id, kind: "zip", relPath: rel, mime: "application/zip", bytes: fs.statSync(safeProjectPath(id, rel)).size });
      return json({ assetId: asset.id, bytes: asset.bytes });
    }
    case "nudge_word": {
      if (!project.audio) throw new ApiError(409, "There is no narration timing to adjust yet.");
      const words = nudgeWord(project.audio.words, a.index, { startMs: a.startMs, endMs: a.endMs }, project.audio.durationMs);
      patchProject(id, { audio: { ...project.audio, words, timingSource: "manual" } });
      return json(getBundle(id));
    }
    case "set_claims":
      patchProject(id, { source: { ...project.source, claims: a.claims } });
      return json(getBundle(id));
    case "transcribe": {
      const assetId = project.source.audioAssetId;
      const asset = assetId ? getAsset(assetId) : null;
      if (!asset) throw new ApiError(400, "Upload an audio file first.");
      const settings = getSettings();
      try {
        const res = await transcribeAudioFile({ projectId: id, audioPath: safeProjectPath(id, asset.relPath), language: project.language, model: settings.models.transcription, settings });
        const rel = "uploads/transcript.json";
        fs.writeFileSync(safeProjectPath(id, rel), JSON.stringify({ text: res.text, words: res.words, provider: "elevenlabs-scribe" }));
        for (const old of listAssets(id, "transcript")) deleteAsset(old.id);
        addAsset({ projectId: id, kind: "transcript", relPath: rel, mime: "application/json", bytes: fs.statSync(safeProjectPath(id, rel)).size, meta: { words: res.words.length, costUsd: res.costUsd } });
        updateProject(id, { keepScript: false, scriptText: res.text, source: { transcriptText: res.text, draftOrigin: "transcript" } });
        return json({ ...getBundle(id), transcription: { words: res.words.length, estimatedCostUsd: res.costUsd } });
      } catch (e) {
        throw new ApiError(502, redact(e instanceof Error ? e.message : String(e)), "transcription_failed");
      }
    }
    case "use_transcript": {
      updateProject(id, { keepScript: false, scriptText: a.text, source: { transcriptText: a.text, draftOrigin: "manual" } });
      return json(getBundle(id));
    }
  }
});
