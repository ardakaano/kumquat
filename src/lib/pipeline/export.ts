import fs from "node:fs";
import path from "node:path";
import { Zip, ZipPassThrough, strToU8 } from "fflate";
import { addAsset, deleteAsset, getAsset, getSettings, listAssets, listProviderCalls, listScenes, listScriptVersions } from "../db/repo";
import { safeProjectPath } from "../paths";
import { run, FFMPEG } from "../media/ffmpeg";
import { toSRT } from "@/shared/captions";
import { findTags, normalizeScript, spokenText, verifyVerbatim, wordTokens } from "@/shared/script";
import { renderHashFor } from "@/shared/render";
import { slugify } from "@/shared/script";
import { getPreset } from "@/shared/styles";
import type { Asset, AssetKind, Project, Scene } from "@/shared/types";

const abs = (project: Project, rel: string) => safeProjectPath(project.id, rel);

function replaceAsset(project: Project, kind: AssetKind, rel: string, mime: string, meta: Record<string, unknown> = {}): Asset {
  for (const old of listAssets(project.id, kind)) {
    if (old.relPath === rel) deleteAsset(old.id);
  }
  return addAsset({ projectId: project.id, kind, relPath: rel, mime, bytes: fs.statSync(abs(project, rel)).size, meta });
}

export function buildManifest(project: Project, scenes: Scene[]) {
  const settings = getSettings();
  const normalized = normalizeScript(project.scriptText);
  const verbatim = verifyVerbatim(project.scriptText, scenes.map((s) => s.text));
  const original = normalizeScript(project.scriptOriginal);
  const tags = findTags(normalized);
  const calls = listProviderCalls(project.id);
  const assets = listAssets(project.id).filter((a) => ["image", "audio", "audio-normalized", "video", "srt"].includes(a.kind));
  return {
    schema: "frameflow.manifest/1",
    generatedAt: new Date().toISOString(),
    project: {
      id: project.id,
      title: project.title,
      mode: project.mode,
      language: project.language,
      format: project.format,
      style: project.style,
      demo: project.demo,
      targetSeconds: project.targetSeconds,
      status: project.status,
    },
    script: {
      keepOriginalScript: project.keepScript,
      originalInput: original,
      normalizedInput: normalized,
      spokenText: spokenText(normalized),
      spokenWordCount: wordTokens(normalized).length,
      identifiedNonSpokenControl: tags.map((t) => ({ kind: t.kind, raw: t.raw, line: t.line })),
      modifiedFromOriginal: normalized !== original,
      verbatimCheck: {
        scenesMatchNormalizedInput: verbatim.ok,
        inputWords: verbatim.inputWords,
        sceneWords: verbatim.sceneWords,
        firstMismatch: verbatim.firstMismatch,
      },
      versions: listScriptVersions(project.id).map((v) => ({ id: v.id, kind: v.kind, label: v.label, createdAt: v.createdAt })),
    },
    source: {
      ...project.source,
      extractedText: project.source.extractedText ? `[${project.source.extractedText.length} characters stored in project]` : undefined,
    },
    audio: project.audio
      ? {
          provider: project.audio.provider,
          model: project.audio.model,
          voiceId: project.audio.voiceId,
          durationMs: project.audio.durationMs,
          userSupplied: project.audio.userSupplied,
          timingSource: project.audio.timingSource,
          approximateTiming: project.audio.approximateTiming,
          words: project.audio.words,
        }
      : null,
    styleBible: project.options.styleBible,
    stylePreset: getPreset(project.style).name,
    scenes: scenes.map((s) => ({
      index: s.idx + 1,
      id: s.id,
      text: s.text,
      startMs: s.startMs,
      durationMs: s.durationMs,
      visualPrompt: s.visualPrompt,
      transition: s.transition,
      motion: s.motion,
      styleOverride: s.styleOverride,
      imageAssetId: s.imageAssetId,
      imageSource: s.imageSource,
      imageHash: s.imageHash,
    })),
    providerCalls: calls.map((c) => ({ provider: c.provider, model: c.model, sceneId: c.sceneId, units: c.units, unit: c.unit, costUsd: c.costUsd, costBasis: c.costBasis, params: { ...c.params, words: undefined } })),
    costs: project.costs,
    render: project.render
      ? { hash: project.render.hash, width: project.render.width, height: project.render.height, fps: project.render.fps, durationMs: project.render.durationMs, validation: project.render.validation }
      : null,
    renderHashNow: renderHashFor(project, scenes, settings),
    assets: assets.map((a) => ({ id: a.id, kind: a.kind, path: a.relPath, mime: a.mime, bytes: a.bytes })),
  };
}

/** Writes SRT, manifest and an MP3 copy of the narration next to the render. */
export async function writeExports(project: Project, scenes: Scene[], signal?: AbortSignal) {
  const words = project.audio?.words ?? [];
  const slug = slugify(project.title, 40);

  const srtRel = `exports/${slug}.srt`;
  fs.writeFileSync(abs(project, srtRel), toSRT(words), "utf8");
  const srt = replaceAsset(project, "srt", srtRel, "application/x-subrip");

  const manifestRel = "exports/manifest.json";
  fs.writeFileSync(abs(project, manifestRel), JSON.stringify(buildManifest(project, scenes), null, 2), "utf8");
  const manifest = replaceAsset(project, "manifest", manifestRel, "application/json");

  let narrationId: string | null = null;
  const norm = project.audio?.normalizedAssetId ? getAsset(project.audio.normalizedAssetId) : null;
  if (norm) {
    const mp3Rel = `exports/${slug}-narration.mp3`;
    try {
      await run(FFMPEG, ["-y", "-v", "error", "-i", abs(project, norm.relPath), "-codec:a", "libmp3lame", "-q:a", "2", abs(project, mp3Rel)], { signal });
      narrationId = replaceAsset(project, "audio", mp3Rel, "audio/mpeg", { export: true, userSupplied: false }).id;
    } catch {
      const wavRel = `exports/${slug}-narration.wav`;
      fs.copyFileSync(abs(project, norm.relPath), abs(project, wavRel));
      narrationId = replaceAsset(project, "audio", wavRel, "audio/wav", { export: true }).id;
    }
  }
  return { srtAssetId: srt.id, manifestAssetId: manifest.id, narrationAssetId: narrationId };
}

/** Streams a zip (media is already compressed, so entries are stored). Returns the zip's project-relative path. */
export async function buildProjectZip(project: Project): Promise<string> {
  const slug = slugify(project.title, 40);
  const rel = `exports/${slug}-package.zip`;
  const out = fs.createWriteStream(abs(project, rel));
  const zip = new Zip();
  const done = new Promise<void>((resolve, reject) => {
    zip.ondata = (err, chunk, final) => {
      if (err) return reject(err);
      out.write(chunk);
      if (final) out.end(() => resolve());
    };
  });

  const addFile = async (name: string, file: string) => {
    const entry = new ZipPassThrough(name);
    zip.add(entry);
    await new Promise<void>((resolve, reject) => {
      const rs = fs.createReadStream(file);
      rs.on("data", (c) => entry.push(c as Uint8Array));
      rs.on("end", () => {
        entry.push(new Uint8Array(0), true);
        resolve();
      });
      rs.on("error", reject);
    });
  };
  const addText = (name: string, text: string) => {
    const entry = new ZipPassThrough(name);
    zip.add(entry);
    entry.push(strToU8(text), true);
  };

  const scenes = listScenes(project.id);
  addText("manifest.json", JSON.stringify(buildManifest(project, scenes), null, 2));
  addText("script.txt", project.scriptText);
  if (project.scriptOriginal && project.scriptOriginal !== project.scriptText) addText("script.original.txt", project.scriptOriginal);

  const wanted = new Set<string>();
  for (const a of listAssets(project.id)) {
    if (["video", "srt", "audio-normalized", "image", "music"].includes(a.kind) || (a.kind === "audio" && a.meta.export)) wanted.add(a.id);
  }
  const final = project.render ? getAsset(project.render.videoAssetId) : null;
  for (const id of wanted) {
    const a = getAsset(id);
    if (!a) continue;
    const file = abs(project, a.relPath);
    if (!fs.existsSync(file)) continue;
    if (a.kind === "video" && final && a.id !== final.id) continue;
    await addFile(`${a.kind === "image" ? "images" : a.kind === "audio-normalized" ? "audio" : "exports"}/${path.basename(a.relPath)}`, file);
  }
  zip.end();
  await done;
  return rel;
}
