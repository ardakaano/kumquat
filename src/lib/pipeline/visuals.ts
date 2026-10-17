import fs from "node:fs";
import path from "node:path";
import { addAsset, findProviderCall, getAsset, listScenes, patchScene, saveProviderCall } from "../db/repo";
import { ensureProjectDirs, safeProjectPath } from "../paths";
import { getImageProvider } from "../providers/registry";
import { ProviderError, type ImageResult } from "../providers/types";
import { rebuildActualCosts } from "../costs";
import type { JobContext } from "./context";
import { CancelledError } from "./context";
import { fileExists, limiter, sha256, withRetry } from "./util";
import { imageHashFor, sceneSeed } from "@/shared/render";
import { imageCostPerImageUsd, imageModelFor } from "@/shared/image-models";
import { sceneNeedsImage } from "@/shared/costs";
import { buildImagePrompt } from "@/shared/styles";
import type { Format, Scene } from "@/shared/types";

export function generationSize(format: Format, demo: boolean) {
  if (demo) return format === "9:16" ? { width: 1296, height: 2304 } : { width: 2304, height: 1296 };
  return format === "9:16" ? { width: 1152, height: 2048 } : { width: 2048, height: 1152 };
}

export interface VisualsResult {
  generated: number;
  reused: number;
  failed: number;
  skippedSceneIds: string[];
}

export async function ensureSceneImages(ctx: JobContext, opts: { sceneIds?: string[] } = {}): Promise<VisualsResult> {
  const project = ctx.project();
  const settings = ctx.settings;
  const all = ctx.scenes();
  const targets = opts.sceneIds ? all.filter((s) => opts.sceneIds!.includes(s.id)) : all;
  const result: VisualsResult = { generated: 0, reused: 0, failed: 0, skippedSceneIds: [] };
  ensureProjectDirs(project.id);

  const todo: Scene[] = [];
  for (const s of targets) {
    const asset = s.imageAssetId ? getAsset(s.imageAssetId, ctx.db) : null;
    const fileOk = asset ? fileExists(safeProjectPath(project.id, asset.relPath)) : false;
    if (fileOk && !sceneNeedsImage(s, project, settings)) {
      result.reused++;
      if (s.imageStatus !== "ready") patchScene(s.id, { imageStatus: "ready", error: null }, ctx.db);
      continue;
    }
    todo.push(s);
  }
  if (!todo.length) return result;

  const liveModel = imageModelFor(project, settings);
  const provider = getImageProvider({ demo: project.demo, settings, model: liveModel });
  const size = generationSize(project.format, project.demo);
  const limit = limiter(project.demo ? 4 : settings.limits.imageConcurrency);
  const stop = new AbortController();
  const signal = AbortSignal.any([ctx.signal, stop.signal]);
  let fatal: unknown = null;
  let done = 0;

  const refs = project.options.styleBible.referenceAssetIds
    .map((id) => getAsset(id, ctx.db))
    .filter((a): a is NonNullable<typeof a> => !!a)
    .map((a) => ({ path: safeProjectPath(project.id, a.relPath), mime: a.mime }));

  await Promise.all(
    todo.map((scene) =>
      limit(async () => {
        if (signal.aborted) return;
        const fresh = listScenes(project.id, ctx.db).find((s) => s.id === scene.id) ?? scene;
        const style = fresh.styleOverride ?? project.style;
        const { prompt, negative } = buildImagePrompt({ visualPrompt: fresh.visualPrompt, presetId: style, bible: project.options.styleBible, format: project.format });
        const seed = sceneSeed(project, fresh);
        const wantedHash = imageHashFor({ scene: fresh, project, modelId: liveModel });
        const model = project.demo ? "demo-procedural" : liveModel;
        const requestHash = sha256(JSON.stringify({ model, prompt, negative, seed, w: size.width, h: size.height, refs: refs.map((r) => path.basename(r.path)) }));
        try {
          patchScene(fresh.id, { imageStatus: "generating", error: null }, ctx.db);
          ctx.progress("visuals", done / todo.length, `Illustrating scene ${fresh.idx + 1} of ${all.length}`);

          let rel: string;
          let assetMeta: Record<string, unknown>;
          const cached = findProviderCall(provider.id, model, requestHash, ctx.db);
          if (cached && cached.projectId === project.id && cached.outputRelPath && fileExists(safeProjectPath(project.id, cached.outputRelPath))) {
            ctx.log("info", `Scene ${fresh.idx + 1}: reused cached image (no provider call)`);
            rel = cached.outputRelPath;
            assetMeta = { ...cached.params, cached: true };
          } else {
            ctx.assertBudget(project.demo ? 0 : imageCostPerImageUsd(liveModel, settings.prices.imageUsd), `scene ${fresh.idx + 1} illustration`);
            ctx.checkpoint();
            const img: ImageResult = await withRetry(
              () => provider.generate({ prompt, negativePrompt: negative, width: size.width, height: size.height, seed, styleId: style, model, referenceImages: refs, label: `DEMO ART · SCENE ${String(fresh.idx + 1).padStart(2, "0")}`, signal }),
              { signal, onRetry: (e, n, ms) => ctx.log("warn", `Scene ${fresh.idx + 1}: attempt ${n} failed (${e instanceof Error ? e.message.slice(0, 140) : e}); retrying in ${Math.round(ms)}ms`) },
            );
            rel = `images/${fresh.id}-${wantedHash.slice(0, 8)}.${img.ext}`;
            fs.writeFileSync(safeProjectPath(project.id, rel), img.bytes);
            assetMeta = { prompt, negative, model: img.model, seed: img.seed, width: img.width, height: img.height, params: img.params, requestId: img.requestId, provider: provider.id, costUsd: img.costUsd, costBasis: img.costBasis };
            saveProviderCall(
              { projectId: project.id, sceneId: fresh.id, provider: provider.id, model, requestHash, params: assetMeta, outputAssetId: null, outputRelPath: rel, units: 1, unit: "images", costUsd: img.costUsd, costBasis: img.costBasis },
              ctx.db,
            );
            ctx.charge(img.costUsd);
          }
          const asset = addAsset({ projectId: project.id, kind: "image", relPath: rel, mime: rel.endsWith(".png") ? "image/png" : rel.endsWith(".webp") ? "image/webp" : "image/jpeg", bytes: fs.statSync(safeProjectPath(project.id, rel)).size, meta: { ...assetMeta, sceneId: fresh.id, demo: project.demo, hash: wantedHash } }, ctx.db);
          patchScene(fresh.id, { imageAssetId: asset.id, imageHash: wantedHash, imageStatus: "ready", imageSource: project.demo ? "demo" : "generated", error: null }, ctx.db);
          result.generated++;
        } catch (e) {
          if (e instanceof CancelledError || signal.aborted) {
            patchScene(fresh.id, { imageStatus: fresh.imageAssetId ? "stale" : "empty" }, ctx.db);
            return;
          }
          const message = e instanceof Error ? e.message : String(e);
          patchScene(fresh.id, { imageStatus: "failed", error: message.slice(0, 500) }, ctx.db);
          ctx.log("error", `Scene ${fresh.idx + 1} failed: ${message}`);
          result.failed++;
          if (e instanceof ProviderError && ["auth", "quota"].includes(e.kind)) {
            fatal = e;
            stop.abort();
          }
          if (e instanceof Error && e.name === "BudgetError") {
            fatal = e;
            stop.abort();
          }
        } finally {
          done++;
        }
      }),
    ),
  );

  rebuildActualCosts(project.id, ctx.db);
  ctx.checkpoint();
  if (fatal) throw fatal;
  if (result.failed) throw new Error(`${result.failed} scene illustration(s) failed. Finished scenes are kept; resume to retry only the failed ones.`);
  return result;
}
