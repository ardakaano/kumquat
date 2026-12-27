import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { z } from "zod";
import { handle, json, type Ctx } from "@/lib/api";
import { addAsset, deleteAsset, getAsset, getProject, listAssets, patchProject } from "@/lib/db/repo";
import { ensureProjectDirs, safeProjectPath } from "@/lib/paths";
import { probe } from "@/lib/media/ffmpeg";
import { extractDocument, documentKind } from "@/lib/importers/document";
import { UrlImportError, fetchArticle } from "@/lib/importers/url";
import { translateText } from "@/lib/importers/translate";
import { getScriptProvider, hasScriptKey } from "@/lib/providers/registry";
import { detectLanguage } from "@/shared/language";
import { getSettings } from "@/lib/db/repo";
import { countWords, normalizeScript } from "@/shared/script";
import { ApiError, getBundle, updateProject } from "@/lib/projects";
import { refreshEstimate } from "@/lib/costs";

type P = Ctx<{ id: string }>;

const AUDIO_EXT = new Set(["mp3", "wav"]);
const MUSIC_EXT = new Set(["mp3", "wav", "m4a"]);

function ext(name: string) {
  return name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
}

function cleanName(name: string) {
  return path.basename(name).replace(/[^\w.\- ()]+/g, "_").slice(0, 80) || "file";
}

async function saveUpload(projectId: string, sub: string, file: File) {
  ensureProjectDirs(projectId);
  const rel = `${sub}/${Date.now().toString(36)}-${cleanName(file.name)}`;
  const bytes = Buffer.from(await file.arrayBuffer());
  fs.writeFileSync(safeProjectPath(projectId, rel), bytes);
  return { rel, bytes };
}

export const POST = handle(async (req, { params }: P) => {
  const { id } = await params;
  const project = getProject(id);
  if (!project) throw new ApiError(404, "Project not found");

  if ((req.headers.get("content-type") ?? "").includes("application/json")) {
    const data = z.object({ kind: z.literal("url"), url: z.string().min(4).max(2000) }).parse(await req.json());
    try {
      const art = await fetchArticle(data.url, project.language);
      const guess = detectLanguage(art.text);
      const target = project.language as "tr" | "en";
      let finalArt = art;
      if (guess.lang && guess.lang !== target && guess.confidence >= 0.45) {
        const settings = getSettings();
        if (hasScriptKey(settings)) {
          try {
            const translator = getScriptProvider({ demo: false, settings });
            const translatedText = await translateText(translator, art.text, target, req.signal);
            const translatedTitle = art.title ? await translateText(translator, art.title, target, req.signal) : art.title;
            finalArt = {
              ...art,
              title: translatedTitle,
              text: normalizeScript(translatedText),
              excerpt: translatedText.slice(0, 280).trim(),
              words: countWords(translatedText),
              warnings: [...art.warnings, `Translated from ${guess.lang} to ${target}.`],
            };
          } catch (te) {
            finalArt = { ...art, warnings: [...art.warnings, `Translation failed: ${te instanceof Error ? te.message : String(te)}`] };
          }
        }
      }
      updateProject(id, {
        keepScript: false,
        source: { url: finalArt.url, urlTitle: finalArt.title, urlSummary: finalArt.excerpt, extractedText: finalArt.text, extractedWordCount: finalArt.words, warnings: finalArt.warnings },
        title: project.title === "Untitled video" && finalArt.title ? finalArt.title.slice(0, 90) : undefined,
      });
      return json({ ...getBundle(id), extracted: { title: finalArt.title, words: finalArt.words, warnings: finalArt.warnings } });
    } catch (e) {
      if (e instanceof UrlImportError) throw new ApiError(422, e.message, "url_failed");
      throw e;
    }
  }

  const form = await req.formData();
  const kind = String(form.get("kind") ?? "");
  const file = form.get("file");
  if (!(file instanceof File)) throw new ApiError(400, "Attach a file in the `file` field.");

  if (kind === "document") {
    if (!documentKind(file.name)) throw new ApiError(400, "Unsupported file type. Use .md, .txt, .pdf or .docx.");
    const bytes = Buffer.from(await file.arrayBuffer());
    let extracted;
    try {
      extracted = await extractDocument(file.name, bytes);
    } catch (e) {
      throw new ApiError(422, e instanceof Error ? e.message : String(e), "document_failed");
    }
    const { rel } = await saveUpload(id, "uploads", file);
    for (const old of listAssets(id, "document")) deleteAsset(old.id);
    addAsset({ projectId: id, kind: "document", relPath: rel, mime: file.type || "application/octet-stream", bytes: bytes.length, meta: { name: file.name, private: true } });
    updateProject(id, {
      keepScript: false,
      source: { documentName: file.name, documentKind: extracted.kind, extractedText: extracted.text, extractedWordCount: extracted.words, warnings: extracted.warnings },
    });
    return json({ ...getBundle(id), extracted: { words: extracted.words, pages: extracted.pages, warnings: extracted.warnings } });
  }

  if (kind === "audio") {
    if (!AUDIO_EXT.has(ext(file.name))) throw new ApiError(400, "Upload an .mp3 or .wav file.");
    if (file.size > 150 * 1024 * 1024) throw new ApiError(400, "Audio is larger than 150 MB.");
    const { rel, bytes } = await saveUpload(id, "uploads", file);
    let durationMs = 0;
    try {
      const p = await probe(safeProjectPath(id, rel));
      if (!p.streams.some((s) => s.codec_type === "audio")) throw new Error("no audio stream");
      durationMs = Math.round(Number(p.format.duration ?? 0) * 1000);
      if (!durationMs) throw new Error("zero duration");
    } catch {
      fs.rmSync(safeProjectPath(id, rel), { force: true });
      throw new ApiError(422, "Could not read that audio file. It may be corrupt or not real MP3/WAV audio.", "audio_unreadable");
    }
    if (durationMs > 5 * 60 * 1000) {
      fs.rmSync(safeProjectPath(id, rel), { force: true });
      throw new ApiError(422, "Audio is longer than 5 minutes. Short-form videos are limited to 5 minutes.", "audio_too_long");
    }
    const prior = project.source.audioAssetId;
    if (prior) {
      const old = getAsset(prior);
      if (old) {
        deleteAsset(old.id);
        fs.rmSync(safeProjectPath(id, old.relPath), { force: true });
      }
    }
    const asset = addAsset({ projectId: id, kind: "audio", relPath: rel, mime: ext(file.name) === "wav" ? "audio/wav" : "audio/mpeg", bytes: bytes.length, meta: { userSupplied: true, durationMs, name: file.name } });
    updateProject(id, { keepScript: false, source: { audioAssetId: asset.id, audioFileName: file.name }, targetSeconds: Math.round(durationMs / 1000) });
    patchProject(id, { finalDurationMs: durationMs });
    refreshEstimate(id);
    return json({ ...getBundle(id), audio: { durationMs } });
  }

  if (kind === "music") {
    if (!MUSIC_EXT.has(ext(file.name))) throw new ApiError(400, "Upload an .mp3, .wav or .m4a track you have the rights to use.");
    const { rel, bytes } = await saveUpload(id, "uploads", file);
    try {
      const p = await probe(safeProjectPath(id, rel));
      if (!p.streams.some((s) => s.codec_type === "audio")) throw new Error("no audio");
    } catch {
      fs.rmSync(safeProjectPath(id, rel), { force: true });
      throw new ApiError(422, "Could not read that audio file.", "audio_unreadable");
    }
    const asset = addAsset({ projectId: id, kind: "music", relPath: rel, mime: file.type || "audio/mpeg", bytes: bytes.length, meta: { userSupplied: true, name: file.name } });
    updateProject(id, { options: { music: { enabled: true, assetId: asset.id } } });
    return json(getBundle(id));
  }

  if (kind === "reference") {
    const bytes = Buffer.from(await file.arrayBuffer());
    let meta;
    try {
      meta = await sharp(bytes).metadata();
    } catch {
      throw new ApiError(422, "That is not a readable image.", "image_unreadable");
    }
    if (!["png", "jpeg", "webp"].includes(meta.format ?? "")) throw new ApiError(400, "Use a PNG, JPEG or WebP image.");
    if (project.options.styleBible.referenceAssetIds.length >= 6) throw new ApiError(400, "A style bible holds at most 6 references.");
    const { rel } = await saveUpload(id, "references", file);
    const asset = addAsset({ projectId: id, kind: "reference", relPath: rel, mime: `image/${meta.format}`, bytes: bytes.length, meta: { name: file.name, width: meta.width, height: meta.height } });
    updateProject(id, { options: { styleBible: { ...project.options.styleBible, referenceAssetIds: [...project.options.styleBible.referenceAssetIds, asset.id] } } });
    return json(getBundle(id));
  }

  throw new ApiError(400, "Unknown import kind. Use document, audio, music, reference or url.");
});
