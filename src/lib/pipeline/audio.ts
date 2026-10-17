import fs from "node:fs";
import path from "node:path";
import { addAsset, deleteAsset, findProviderCall, getAsset, listAssets, patchProject, saveProviderCall, setSceneDurations } from "../db/repo";
import { ensureProjectDirs, safeProjectPath } from "../paths";
import { getTranscriptionProvider, getVoiceProvider } from "../providers/registry";
import type { SynthesizeRequest, SynthesizeResult } from "../providers/types";
import { concatAudio, loudnorm, makeSilence, mediaDurationMs, speechBounds, toWav, trimSilenceAndPad, waveformPeaks } from "../media/ffmpeg";
import { rebuildActualCosts } from "../costs";
import { sha256, withRetry, fileExists } from "./util";
import type { JobContext } from "./context";
import { approximateWordTimings } from "@/shared/captions";
import { audioHashFor } from "@/shared/render";
import { spokenText, wordTokens } from "@/shared/script";
import { reconcileScenes } from "@/shared/timing";
import type { AudioInfo, Language, WordTiming } from "@/shared/types";

const SCENE_PAD_MS = 260;
const FINAL_PAD_MS = 650;

export const DEMO_VOICE_DEFAULT: Record<Language, string> = { tr: "demo:Yelda", en: "demo:Samantha" };

export function ttsTextFor(text: string, supportsTags: boolean) {
  return supportsTags ? spokenText(text, { keepExpressive: true }) : spokenText(text);
}

function voiceSetup(ctx: JobContext) {
  const project = ctx.project();
  const settings = ctx.settings;
  const model = project.demo ? "demo-system-voice" : project.options.voiceModel || settings.models.voice;
  const caps = project.demo ? { supportsTags: false, supportsAlignment: false } : settings.voiceModels[model] ?? { supportsTags: false, supportsAlignment: false };
  const voiceId = project.options.voiceId || (project.demo ? DEMO_VOICE_DEFAULT[project.language] : settings.voice.defaultVoiceId[project.language]);
  const providerId = project.demo ? "demo-voice" : "elevenlabs";
  return { project, settings, model, caps, voiceId, providerId };
}

export function currentAudioHash(ctx: JobContext) {
  const v = voiceSetup(ctx);
  return audioHashFor({ script: v.project.scriptText, voiceId: v.voiceId, model: v.model, provider: v.providerId });
}

function abs(projectId: string, rel: string) {
  return safeProjectPath(projectId, rel);
}

async function synthCached(
  ctx: JobContext,
  req: Omit<SynthesizeRequest, "signal">,
  withAlignment: boolean,
  providerId: string,
  label: string,
): Promise<{ file: string; words: WordTiming[] | null; characters: number }> {
  const { projectId, settings } = ctx;
  const project = ctx.project();
  const hash = sha256(JSON.stringify({ providerId, model: req.model, voice: req.voiceId, text: req.text, withAlignment, lang: req.language, st: req.stability, sim: req.similarity }));
  const cached = findProviderCall(providerId, req.model, hash, ctx.db);
  if (cached && cached.projectId === projectId && cached.outputRelPath && fileExists(abs(projectId, cached.outputRelPath))) {
    ctx.log("info", `${label}: reused cached audio (no provider call)`);
    return { file: abs(projectId, cached.outputRelPath), words: (cached.params.words as WordTiming[] | undefined) ?? null, characters: cached.units * 1000 };
  }

  const provider = getVoiceProvider({ demo: project.demo, settings });
  const estimate = project.demo ? 0 : (req.text.length / 1000) * settings.prices.voicePer1kCharsUsd;
  ctx.assertBudget(estimate, label);
  ctx.checkpoint();
  const result: SynthesizeResult = await withRetry(
    () => provider.synthesize({ ...req, signal: ctx.signal }, { withAlignment }),
    {
      signal: ctx.signal,
      onRetry: (e, n, ms) => ctx.log("warn", `${label}: attempt ${n} failed (${e instanceof Error ? e.message.slice(0, 140) : e}); retrying in ${Math.round(ms)}ms`),
    },
  );
  const rel = `audio/cache/${hash.slice(0, 20)}.${result.ext}`;
  fs.mkdirSync(path.dirname(abs(projectId, rel)), { recursive: true });
  fs.writeFileSync(abs(projectId, rel), result.bytes);
  saveProviderCall(
    {
      projectId,
      sceneId: null,
      provider: providerId,
      model: req.model,
      requestHash: hash,
      params: { label, withAlignment, voiceId: req.voiceId, language: req.language, words: result.words, characters: result.characters, requestId: result.requestId },
      outputAssetId: null,
      outputRelPath: rel,
      units: result.characters / 1000,
      unit: "1k chars",
      costUsd: result.costUsd,
      costBasis: result.costBasis,
    },
    ctx.db,
  );
  ctx.charge(result.costUsd);
  return { file: abs(projectId, rel), words: result.words, characters: result.characters };
}

function clearOldAudio(ctx: JobContext) {
  for (const kind of ["audio", "audio-normalized", "waveform"] as const) {
    for (const a of listAssets(ctx.projectId, kind, ctx.db)) {
      if (a.meta.userSupplied) continue;
      deleteAsset(a.id, ctx.db);
      fs.rmSync(abs(ctx.projectId, a.relPath), { force: true });
    }
  }
}

async function finishAudio(
  ctx: JobContext,
  raw: { wavPath: string; durationMs: number },
  words: WordTiming[],
  meta: { provider: string; model: string; voiceId: string; scriptHash: string; approximate: boolean; timingSource: AudioInfo["timingSource"]; userSupplied: boolean; sceneDurations?: number[]; rawAssetId?: string },
): Promise<AudioInfo> {
  const { projectId } = ctx;
  ensureProjectDirs(projectId);
  ctx.progress("audio", 0.85, "Normalising loudness");
  const normRel = "audio/narration.norm.wav";
  const norm = await loudnorm(raw.wavPath, abs(projectId, normRel), { signal: ctx.signal });
  ctx.log("info", `Loudness normalised (${norm.applied}, target -16 LUFS)`);
  const durationMs = await mediaDurationMs(abs(projectId, normRel));

  const wf = await waveformPeaks(abs(projectId, normRel), 900);
  const wfRel = "audio/waveform.json";
  fs.writeFileSync(abs(projectId, wfRel), JSON.stringify(wf));

  let rawAssetId = meta.rawAssetId;
  if (!rawAssetId) {
    const rawRel = "audio/narration.raw.wav";
    if (path.resolve(raw.wavPath) !== path.resolve(abs(projectId, rawRel))) fs.copyFileSync(raw.wavPath, abs(projectId, rawRel));
    rawAssetId = addAsset({ projectId, kind: "audio", relPath: rawRel, mime: "audio/wav", bytes: fs.statSync(abs(projectId, rawRel)).size, meta: { durationMs: raw.durationMs, provider: meta.provider } }, ctx.db).id;
  }
  const normAsset = addAsset({ projectId, kind: "audio-normalized", relPath: normRel, mime: "audio/wav", bytes: fs.statSync(abs(projectId, normRel)).size, meta: { durationMs, loudnorm: norm.applied } }, ctx.db);
  const wfAsset = addAsset({ projectId, kind: "waveform", relPath: wfRel, mime: "application/json", bytes: fs.statSync(abs(projectId, wfRel)).size, meta: {} }, ctx.db);

  const scenes = ctx.scenes();
  let durations: number[];
  if (meta.sceneDurations) {
    const total = meta.sceneDurations.reduce((a, b) => a + b, 0);
    durations = meta.sceneDurations.map((d, i) => (i === meta.sceneDurations!.length - 1 ? d + (durationMs - total) : d));
  } else {
    const spans = reconcileScenes(scenes.map((s) => s.text), words, durationMs);
    durations = spans ? spans.map((s) => s.endMs - s.startMs) : scenes.map((s) => Math.round(durationMs / scenes.length));
    if (!spans) ctx.log("warn", "Scene boundaries could not be aligned to words; scenes were distributed evenly.");
  }
  setSceneDurations(projectId, scenes.map((s, i) => ({ id: s.id, durationMs: durations[i] })), ctx.db);

  const info: AudioInfo = {
    assetId: rawAssetId,
    normalizedAssetId: normAsset.id,
    waveformAssetId: wfAsset.id,
    durationMs,
    provider: meta.provider,
    model: meta.model,
    voiceId: meta.voiceId,
    scriptHash: meta.scriptHash,
    words,
    approximateTiming: meta.approximate,
    timingSource: meta.timingSource,
    userSupplied: meta.userSupplied,
  };
  patchProject(projectId, { audio: info, finalDurationMs: durationMs }, ctx.db);
  rebuildActualCosts(projectId, ctx.db);
  return info;
}

/** Narration for Script/Topic/Document/URL projects: ElevenLabs (or the DEMO voice). */
async function synthesizeNarration(ctx: JobContext): Promise<AudioInfo> {
  const v = voiceSetup(ctx);
  const { project, settings, model, caps, voiceId, providerId } = v;
  if (!project.demo && !voiceId) throw new Error("No voice selected. Choose a voice in the wizard or set a default voice in Settings.");
  const scriptHash = currentAudioHash(ctx);
  const scenes = ctx.scenes();
  ensureProjectDirs(project.id);
  const base = { language: project.language, voiceId, model, stability: settings.voice.stability, similarity: settings.voice.similarity };

  const wavPath = abs(project.id, "audio/narration.raw.wav");
  let words: WordTiming[];
  let approximate = false;
  let timingSource: AudioInfo["timingSource"];

  const wholeText = ttsTextFor(project.scriptText, caps.supportsTags);
  const fitsOneRequest = !("maxChars" in caps && caps.maxChars) || wholeText.length <= (caps.maxChars as number);
  if (caps.supportsAlignment && !fitsOneRequest) {
    ctx.log("warn", `Script is ${wholeText.length} characters, above ${model}'s ${caps.maxChars} per request; synthesising scene by scene instead.`);
  }
  if (caps.supportsAlignment && fitsOneRequest) {
    ctx.progress("audio", 0.1, "Synthesising narration with alignment");
    const text = wholeText;
    const res = await synthCached(ctx, { ...base, text }, true, providerId, "Narration");
    await toWav(res.file, wavPath, { sampleRate: 44100, channels: 1, signal: ctx.signal });
    const durationMs = await mediaDurationMs(wavPath);
    const expected = wordTokens(project.scriptText);
    if (res.words && res.words.length === expected.length) {
      words = res.words.map((w, i) => ({ text: expected[i], startMs: w.startMs, endMs: w.endMs }));
      timingSource = "provider-alignment";
    } else {
      ctx.log("warn", `Alignment returned ${res.words?.length ?? 0} words, expected ${expected.length}. Caption timing is approximate.`);
      words = approximateWordTimings(expected, 0, durationMs);
      approximate = true;
      timingSource = "estimated";
    }
    return finishAudio(ctx, { wavPath, durationMs }, words, { provider: providerId, model, voiceId, scriptHash, approximate, timingSource, userSupplied: false });
  }

  // Scene-by-scene synthesis: scene boundaries are measured from real audio; word timing inside a scene is approximate.
  const partFiles: string[] = [];
  const sceneMs: number[] = [];
  words = [];
  let offset = 0;
  for (let i = 0; i < scenes.length; i++) {
    ctx.checkpoint();
    const scene = scenes[i];
    ctx.progress("audio", 0.05 + (0.75 * i) / scenes.length, `Narrating scene ${i + 1} of ${scenes.length}`);
    const text = ttsTextFor(scene.text, caps.supportsTags).trim();
    const pad = i === scenes.length - 1 ? FINAL_PAD_MS : SCENE_PAD_MS;
    const trimmed = abs(project.id, `audio/cache/scene-${sha256(`${providerId}|${model}|${voiceId}|${text}|${pad}`).slice(0, 16)}.wav`);
    if (!fileExists(trimmed)) {
      fs.mkdirSync(path.dirname(trimmed), { recursive: true });
      if (!text) {
        await makeSilence(trimmed, 500 + pad, ctx.signal);
      } else {
        const res = await synthCached(ctx, { ...base, text, previousText: scenes[i - 1]?.text, nextText: scenes[i + 1]?.text }, false, providerId, `Scene ${i + 1} narration`);
        await trimSilenceAndPad(res.file, trimmed, pad, ctx.signal);
      }
    }
    const total = await mediaDurationMs(trimmed);
    const speech = Math.max(200, total - pad);
    partFiles.push(trimmed);
    sceneMs.push(total);
    words.push(...approximateWordTimings(wordTokens(scene.text), offset, offset + speech));
    offset += total;
  }
  ctx.progress("audio", 0.82, "Joining scene audio");
  await concatAudio(partFiles, wavPath, ctx.signal);
  const durationMs = await mediaDurationMs(wavPath);
  const sceneDurations = sceneMs;
  approximate = true;
  timingSource = "scene-measured";
  return finishAudio(ctx, { wavPath, durationMs }, words, { provider: providerId, model, voiceId, scriptHash, approximate, timingSource, userSupplied: false, sceneDurations });
}

/** Audio mode: the supplied recording is authoritative and ElevenLabs TTS is never called. */
async function importSuppliedAudio(ctx: JobContext): Promise<AudioInfo> {
  const project = ctx.project();
  const assetId = project.source.audioAssetId;
  const asset = assetId ? getAsset(assetId, ctx.db) : null;
  if (!asset) throw new Error("No audio file has been uploaded for this project.");
  const input = abs(project.id, asset.relPath);
  if (!fileExists(input)) throw new Error("The uploaded audio file is missing from disk.");
  if (!project.scriptText.trim()) throw new Error("A transcript is required. Paste one or run transcription, then review it.");

  ctx.progress("audio", 0.1, "Reading supplied audio");
  const wav = abs(project.id, "audio/narration.raw.wav");
  ensureProjectDirs(project.id);
  await toWav(input, wav, { sampleRate: 44100, channels: 1, signal: ctx.signal });
  const durationMs = await mediaDurationMs(wav);

  const tokens = wordTokens(project.scriptText);
  let words: WordTiming[] | null = null;
  let timingSource: AudioInfo["timingSource"] = "transcript";
  let approximate = true;

  const tr = listAssets(project.id, "transcript", ctx.db).at(-1);
  if (tr && fileExists(abs(project.id, tr.relPath))) {
    const stored = JSON.parse(fs.readFileSync(abs(project.id, tr.relPath), "utf8")) as { words?: WordTiming[] };
    if (stored.words?.length === tokens.length) {
      words = stored.words.map((w, i) => ({ text: tokens[i], startMs: w.startMs, endMs: w.endMs }));
      timingSource = "transcript";
      approximate = false;
    } else if (stored.words?.length) {
      ctx.log("warn", `Transcript was edited after transcription (${stored.words.length} → ${tokens.length} words); timing falls back to an approximation.`);
    }
  }
  if (!words) {
    const bounds = await speechBounds(wav, durationMs);
    words = approximateWordTimings(tokens, bounds.startMs, bounds.endMs);
    ctx.log("warn", `No word timing available for the supplied audio; spread across detected speech (${(bounds.startMs / 1000).toFixed(1)}s to ${(bounds.endMs / 1000).toFixed(1)}s). Adjust captions manually if needed.`);
  }
  return finishAudio(ctx, { wavPath: wav, durationMs }, words, {
    provider: "user-supplied",
    model: "",
    voiceId: "",
    scriptHash: sha256(project.scriptText).slice(0, 16),
    approximate,
    timingSource,
    userSupplied: true,
    rawAssetId: asset.id,
  });
}

export async function ensureAudio(ctx: JobContext): Promise<{ reused: boolean; info: AudioInfo }> {
  const project = ctx.project();
  const existing = project.audio;
  const normalized = existing?.normalizedAssetId ? getAsset(existing.normalizedAssetId, ctx.db) : null;
  const present = normalized && fileExists(abs(project.id, normalized.relPath));

  if (project.mode === "audio") {
    const sourceHash = sha256(project.scriptText).slice(0, 16);
    if (existing && present && existing.userSupplied && existing.scriptHash === sourceHash && existing.assetId === project.source.audioAssetId) {
      return { reused: true, info: existing };
    }
    clearOldAudio(ctx);
    return { reused: false, info: await importSuppliedAudio(ctx) };
  }

  const wanted = currentAudioHash(ctx);
  if (existing && present && existing.scriptHash === wanted) return { reused: true, info: existing };
  clearOldAudio(ctx);
  return { reused: false, info: await synthesizeNarration(ctx) };
}

export async function transcribeAudioFile(args: { projectId: string; audioPath: string; language: Language; model: string; signal?: AbortSignal; settings: Parameters<typeof getTranscriptionProvider>[0]["settings"] }) {
  const provider = getTranscriptionProvider({ settings: args.settings });
  if (!provider) throw new Error("No transcription service is configured. Set ELEVENLABS_API_KEY or paste a transcript manually.");
  return provider.transcribe({ audioPath: args.audioPath, language: args.language, model: args.model, signal: args.signal });
}
