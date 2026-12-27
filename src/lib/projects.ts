import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { getDb } from "./db";
import { ApiError } from "./errors";
import { assertStyleExists } from "./styles";
import {
  activeJobFor,
  addAsset,
  addScriptVersion,
  createJob,
  createProject,
  deleteProject,
  deleteSceneRow,
  getAsset,
  getJob,
  getProject,
  getScene,
  getScriptVersion,
  getSettings,
  getWorkerStatus,
  insertSceneAfter,
  lastJobFor,
  listAssets,
  listJobSteps,
  listLogs,
  listProjects,
  listScenes,
  listScriptVersions,
  normalizeSceneIndexes,
  patchProject,
  patchScene,
  requestCancel,
  setSceneDurations,
  setSceneOrder,
  type NewProject,
} from "./db/repo";
import { newProjectId } from "./ids";
import { withLock } from "./locks";
import { ensureProjectDirs, safeProjectPath } from "./paths";
import { hasScriptKey, getScriptProvider } from "./providers/registry";
import { keyPresent, keyStatus } from "./providers/types";
import { activeScriptModel, scriptTokenCostUsd } from "@/shared/llm-models";
import { buildStoryboard } from "./pipeline/storyboard";
import { addActualCost, refreshEstimate } from "./costs";
import { customStylesFor } from "@/shared/render";
import { estimateCost, sceneNeedsImage, suggestedMaxSpendCents, toCents } from "@/shared/costs";
import { imageCostPerImageUsd, imageModelFor } from "@/shared/image-models";
import { deriveSteps, isRunning, nextActionFor } from "@/shared/state";
import {
  countWords,
  estimateSpeakingMs,
  findTags,
  normalizeScript,
  targetWordsFor,
  tagWarnings,
  verifyVerbatim,
  wpmFor,
} from "@/shared/script";
import { defaultStyleBible } from "@/shared/styles";
import { adjustSceneDuration, reconcileScenes } from "@/shared/timing";
import {
  ProjectOptionsSchema,
  type ProjectOptionsPatch,
  type AppSettings,
  type Claim,
  type Format,
  type InputMode,
  type Language,
  type Motion,
  type Project,
  type ProjectOptions,
  type ProjectSource,
  type Scene,
  type StyleId,
  type Transition,
} from "@/shared/types";

export { ApiError };

const conflict = (m: string, code?: string) => new ApiError(409, m, code);
const bad = (m: string, code?: string) => new ApiError(400, m, code);

export function settingsWpm(settings: AppSettings, language: Language) {
  return wpmFor(language, { tr: settings.speaking.wpmTr, en: settings.speaking.wpmEn });
}

/* -------------------------------- create -------------------------------- */

export interface CreateInput {
  mode: InputMode;
  title?: string;
  language: Language;
  style: StyleId;
  format: Format;
  targetSeconds: number;
  demo: boolean;
  keepScript?: boolean;
  scriptText?: string;
  source?: ProjectSource;
  options?: ProjectOptionsPatch;
  batchId?: string | null;
}

function deriveTitle(input: CreateInput) {
  const raw =
    input.title?.trim() ||
    input.source?.topic?.trim() ||
    input.source?.urlTitle?.trim() ||
    input.source?.documentName?.replace(/\.[a-z0-9]+$/i, "").trim() ||
    input.source?.audioFileName?.replace(/\.[a-z0-9]+$/i, "").trim() ||
    (input.scriptText ?? "").trim().split(/\n/)[0].split(/\s+/).slice(0, 8).join(" ") ||
    "Untitled video";
  return raw.length > 90 ? `${raw.slice(0, 87)}…` : raw;
}

export function createDraft(input: CreateInput) {
  assertStyleExists(input.style);
  const title = deriveTitle(input);
  const script = input.scriptText ? normalizeScript(input.scriptText) : "";
  const settings = getSettings();
  const options = ProjectOptionsSchema.parse({
    captionStyle: settings.defaults.captionStyle,
    ...input.options,
    styleBible: input.options?.styleBible ?? defaultStyleBible(input.style),
  });
  const np: NewProject = {
    id: newProjectId(title),
    title,
    mode: input.mode,
    language: input.language,
    style: input.style,
    format: input.format,
    targetSeconds: input.targetSeconds,
    demo: input.demo,
    keepScript: input.keepScript ?? (input.mode === "script"),
    scriptText: script,
    options,
    source: { ...input.source, draftOrigin: input.source?.draftOrigin ?? (input.mode === "script" ? "pasted" : undefined) },
    status: script ? "script_ready" : "draft",
    batchId: input.batchId ?? null,
  };
  const project = createProject(np);
  ensureProjectDirs(project.id);
  refreshEstimate(project.id);
  return getProject(project.id)!;
}

/* -------------------------------- update -------------------------------- */

export interface UpdateInput {
  title?: string;
  language?: Language;
  style?: StyleId;
  format?: Format;
  targetSeconds?: number;
  demo?: boolean;
  keepScript?: boolean;
  scriptText?: string;
  options?: ProjectOptionsPatch;
  source?: Partial<ProjectSource>;
  scriptLabel?: string;
}

function assertIdle(p: Project) {
  if (isRunning(p.status)) throw conflict("A job is running for this project. Cancel it before editing.", "busy");
}

function afterEdit(projectId: string) {
  const p = getProject(projectId)!;
  if (p.status === "complete") patchProject(projectId, { status: "storyboard_ready" });
  refreshEstimate(projectId);
}

export function updateProject(id: string, input: UpdateInput): Project {
  const p = getProject(id);
  if (!p) throw new ApiError(404, "Project not found");
  const onlyTitle = Object.keys(input).every((k) => k === "title");
  if (!onlyTitle) assertIdle(p);

  const patch: Parameters<typeof patchProject>[1] = {};
  if (input.title !== undefined) patch.title = input.title.trim().slice(0, 120) || p.title;
  if (input.targetSeconds !== undefined) patch.targetSeconds = Math.min(300, Math.max(10, Math.round(input.targetSeconds)));

  let options = p.options;
  if (input.options) {
    options = ProjectOptionsSchema.parse({ ...p.options, ...input.options, music: { ...p.options.music, ...input.options.music }, styleBible: { ...p.options.styleBible, ...input.options.styleBible } });
  }
  if (input.language && input.language !== p.language) {
    patch.language = input.language;
    if (input.options?.voiceId === undefined) options = { ...options, voiceId: "", voiceLabel: "" };
    if (input.options?.languageConfirmed === undefined) options = { ...options, languageConfirmed: false };
    if (input.options?.voiceConfirmed === undefined) options = { ...options, voiceConfirmed: false };
  }
  if (input.style && input.style !== p.style) {
    assertStyleExists(input.style);
    patch.style = input.style;
    options = { ...options, styleBible: { ...options.styleBible, presetId: input.style } };
  }
  if (input.format) patch.format = input.format;
  if (input.demo !== undefined) {
    patch.demo = input.demo;
    if (input.demo !== p.demo) options = { ...options, ...(input.options?.voiceId === undefined ? { voiceId: "", voiceLabel: "" } : {}), ...(input.options?.voiceConfirmed === undefined ? { voiceConfirmed: false } : {}), maxSpendCents: null };
  }
  if (input.keepScript !== undefined) patch.keepScript = input.keepScript;
  if (input.source) patch.source = { ...p.source, ...input.source };
  patch.options = options;

  if (input.scriptText !== undefined) {
    const next = normalizeScript(input.scriptText);
    if (next !== normalizeScript(p.scriptText)) {
      const locked = input.keepScript === undefined ? p.keepScript : input.keepScript;
      if (locked) throw conflict("Keep Original Script is on. Unlock the script before editing the narration.", "script_locked");
      addScriptVersion(id, "edit", input.scriptLabel ?? "Before manual edit", p.scriptText);
      patch.scriptText = next;
      const afterStoryboard = !["draft", "script_ready", "awaiting_script_approval"].includes(p.status);
      patch.status = next ? (afterStoryboard ? "awaiting_script_approval" : p.status === "draft" ? "script_ready" : p.status) : "draft";
    }
  }
  patchProject(id, patch);
  afterEdit(id);
  return getProject(id)!;
}

export function deleteProjectById(id: string) {
  const p = getProject(id);
  if (!p) return;
  const job = activeJobFor(id);
  if (job) requestCancel(job.id);
  deleteProject(id);
}

/* ---------------------------- script lifecycle ---------------------------- */

export function requestScriptApproval(id: string) {
  const p = getProject(id);
  if (!p) throw new ApiError(404, "Project not found");
  assertIdle(p);
  if (!p.scriptText.trim()) throw bad("The script is empty.");
  patchProject(id, { status: "awaiting_script_approval", error: null });
  return getProject(id)!;
}

export async function approveScriptAndBuild(id: string) {
  const p = getProject(id);
  if (!p) throw new ApiError(404, "Project not found");
  assertIdle(p);
  if (!p.scriptText.trim()) throw bad("The script is empty. Add narration first.");
  if (p.mode === "topic" && (p.source.claims ?? []).some((c) => !c.verified && !c.approved)) {
    throw bad("Some claims could not be verified. Approve or edit each flagged claim before continuing.", "claims_unreviewed");
  }
  if (p.mode === "audio" && !p.source.audioAssetId) throw bad("Upload the audio file first.");
  const result = await buildStoryboard(id);
  return { project: getProject(id)!, ...result };
}

export function draftScript(id: string) {
  return withLock(`draft:${id}`, () => draftScriptNow(id));
}

async function draftScriptNow(id: string) {
  const p = getProject(id);
  if (!p) throw new ApiError(404, "Project not found");
  assertIdle(p);
  const settings = getSettings();
  const targetWords = targetWordsFor(p.targetSeconds, settingsWpm(settings, p.language));
  const source =
    p.mode === "topic"
      ? p.source.topic ?? ""
      : p.source.extractedText ?? "";
  if (!source.trim()) throw bad(p.mode === "topic" ? "Enter a topic first." : "There is no extracted source text to draft from.");
  const scriptModel = activeScriptModel(settings);
  if (p.mode === "topic" && !p.demo && !hasScriptKey(settings)) {
    throw bad(`Topic to Video needs ${scriptModel.keyName} (${scriptModel.providerLabel}) in .env. Add it in Settings, or write the script yourself with Script to Video.`, "missing_key");
  }
  if (p.mode === "topic" && p.demo) {
    throw bad("DEMO mode has no writing model. Use Script to Video (try the sample script) or add a writing provider key and turn DEMO off.", "demo_topic");
  }
  const provider = getScriptProvider({ demo: p.demo, settings });
  const draft = await provider.draft({
    kind: p.mode === "topic" ? "topic" : p.mode === "url" ? "url" : "document",
    language: p.language,
    targetWords,
    topic: p.source.topic,
    angle: p.source.angle,
    audience: p.source.audience,
    thesis: p.source.thesis,
    references: p.source.references ?? (p.source.url ? [p.source.url] : undefined),
    sourceText: p.mode === "topic" ? undefined : source,
    research: p.source.research,
  });
  if (!draft.script.trim()) throw bad("The draft came back empty. Try again or paste the narration manually.");
  if (draft.usage.inputTokens || draft.usage.outputTokens) {
    const usd = scriptTokenCostUsd(draft.usage, settings);
    const label = scriptModel.provider === "openrouter" ? `${scriptModel.label} (OpenRouter)` : provider.model;
    addActualCost(id, { id: "claude-draft", label: `Narration draft · ${label}`, units: Number((((draft.usage.inputTokens ?? 0) + (draft.usage.outputTokens ?? 0)) / 1e6).toFixed(4)), unit: "Mtok", unitPriceUsd: usd, totalUsd: usd, basis: "measured-units" });
  }
  if (p.scriptText.trim()) addScriptVersion(id, "draft", "Before new draft", p.scriptText);
  const claims: Claim[] = draft.claims;
  const ai = provider.id === "anthropic" || provider.id === "openrouter";
  patchProject(id, {
    scriptText: normalizeScript(draft.script),
    scriptOriginal: normalizeScript(draft.script),
    source: { ...p.source, claims, urlSummary: draft.summary ?? p.source.urlSummary, draftOrigin: provider.id === "anthropic" ? "claude" : provider.id === "openrouter" ? "openrouter" : "extractive" },
    status: "awaiting_script_approval",
    error: null,
  });
  refreshEstimate(id);
  return { project: getProject(id)!, provider: provider.id, aiAssisted: ai };
}

export async function proposeRewrite(id: string, mode: "polish" | "fit", targetSeconds?: number) {
  const p = getProject(id);
  if (!p) throw new ApiError(404, "Project not found");
  const settings = getSettings();
  const seconds = targetSeconds ?? p.targetSeconds;
  const targetWords = targetWordsFor(seconds, settingsWpm(settings, p.language));
  const provider = getScriptProvider({ demo: p.demo, settings });
  if (mode === "polish" && provider.id === "local") {
    throw bad(`Polish copy needs a writing provider key (${activeScriptModel(settings).keyName} for the provider selected in Settings) and DEMO mode off. Your script is untouched.`, "missing_key");
  }
  const out = await provider.rewrite({ script: p.scriptText, language: p.language, mode, targetWords });
  if (out.usage.inputTokens || out.usage.outputTokens) {
    const usd = scriptTokenCostUsd(out.usage, settings);
    const m = activeScriptModel(settings);
    const label = m.provider === "openrouter" ? `${m.label} (OpenRouter)` : provider.model;
    addActualCost(id, { id: `claude-${mode}`, label: `${mode === "polish" ? "Polish copy" : "Fit to duration"} · ${label}`, units: Number((((out.usage.inputTokens ?? 0) + (out.usage.outputTokens ?? 0)) / 1e6).toFixed(4)), unit: "Mtok", unitPriceUsd: usd, totalUsd: usd, basis: "measured-units" });
  }
  return {
    original: p.scriptText,
    proposed: normalizeScript(out.script),
    provider: provider.id,
    originalWords: countWords(p.scriptText),
    proposedWords: countWords(out.script),
    targetWords,
    changed: normalizeScript(out.script) !== normalizeScript(p.scriptText),
  };
}

export function acceptRewrite(id: string, text: string, label: string) {
  const p = getProject(id);
  if (!p) throw new ApiError(404, "Project not found");
  assertIdle(p);
  const next = normalizeScript(text);
  if (!next) throw bad("The proposed script is empty.");
  addScriptVersion(id, "rewrite", `Before: ${label}`, p.scriptText);
  const afterStoryboard = !["draft", "script_ready", "awaiting_script_approval"].includes(p.status);
  patchProject(id, { scriptText: next, status: afterStoryboard ? "awaiting_script_approval" : p.status });
  afterEdit(id);
  return getProject(id)!;
}

export function restoreScript(id: string, versionId: string | "original") {
  const p = getProject(id);
  if (!p) throw new ApiError(404, "Project not found");
  assertIdle(p);
  let text: string;
  if (versionId === "original") text = p.scriptOriginal;
  else {
    const v = getScriptVersion(versionId);
    if (!v || v.projectId !== id) throw new ApiError(404, "Version not found");
    text = v.text;
  }
  addScriptVersion(id, "restore", "Before restore", p.scriptText);
  const afterStoryboard = !["draft", "script_ready", "awaiting_script_approval"].includes(p.status);
  patchProject(id, { scriptText: normalizeScript(text), keepScript: versionId === "original" ? true : p.keepScript, status: afterStoryboard ? "awaiting_script_approval" : p.status });
  afterEdit(id);
  return getProject(id)!;
}

/* --------------------------------- scenes --------------------------------- */

function recomposeScript(projectId: string, scenes: Scene[], prior: string) {
  // Joining scenes with the paragraph breaks they had in the script keeps the script readable.
  let out = "";
  let cursor = 0;
  for (const s of scenes) {
    const at = prior.indexOf(s.text, cursor);
    const sep = at > cursor ? prior.slice(cursor, at) : out ? " " : "";
    out += (out ? (/^\s+$/.test(sep) ? sep : " ") : "") + s.text;
    if (at >= 0) cursor = at + s.text.length;
  }
  return normalizeScript(out);
}

export interface ScenePatchInput {
  visualPrompt?: string;
  transition?: Transition;
  motion?: Motion;
  styleOverride?: StyleId | null;
  notes?: string;
  text?: string;
  durationMs?: number;
}

export function updateScene(projectId: string, sceneId: string, input: ScenePatchInput) {
  const p = getProject(projectId);
  const scene = getScene(sceneId);
  if (!p || !scene || scene.projectId !== projectId) throw new ApiError(404, "Scene not found");
  assertIdle(p);
  const patch: Parameters<typeof patchScene>[1] = {};
  if (input.visualPrompt !== undefined) {
    patch.visualPrompt = input.visualPrompt.slice(0, 1500);
    if (scene.imageAssetId && scene.imageSource !== "uploaded" && input.visualPrompt !== scene.visualPrompt) patch.imageStatus = "stale";
  }
  if (input.styleOverride !== undefined) {
    if (input.styleOverride) assertStyleExists(input.styleOverride);
    patch.styleOverride = input.styleOverride;
    if (scene.imageAssetId && scene.imageSource !== "uploaded" && input.styleOverride !== scene.styleOverride) patch.imageStatus = "stale";
  }
  if (input.transition) patch.transition = scene.idx === 0 ? "cut" : input.transition;
  if (input.motion) patch.motion = input.motion;
  if (input.notes !== undefined) patch.notes = input.notes.slice(0, 600);

  if (input.text !== undefined && input.text.trim() !== scene.text.trim()) {
    if (p.keepScript) throw conflict("Keep Original Script is on. Unlock the script to change spoken text.", "script_locked");
    const scenes = listScenes(projectId);
    const idx = p.scriptText.indexOf(scene.text);
    const nextScript = idx >= 0 ? normalizeScript(p.scriptText.slice(0, idx) + input.text.trim() + p.scriptText.slice(idx + scene.text.length)) : recomposeScript(projectId, scenes.map((s) => (s.id === sceneId ? { ...s, text: input.text!.trim() } : s)), p.scriptText);
    addScriptVersion(projectId, "edit", `Before editing scene ${scene.idx + 1}`, p.scriptText);
    patch.text = input.text.trim();
    patchProject(projectId, { scriptText: nextScript });
  }
  patchScene(sceneId, patch);

  if (input.durationMs !== undefined) {
    const scenes = listScenes(projectId);
    const durations = scenes.map((s) => s.durationMs);
    if (p.audio) {
      const next = adjustSceneDuration(durations, scene.idx, input.durationMs);
      setSceneDurations(projectId, scenes.map((s, i) => ({ id: s.id, durationMs: next[i] })));
    } else {
      setSceneDurations(projectId, [{ id: sceneId, durationMs: Math.max(800, input.durationMs) }]);
    }
  }
  afterEdit(projectId);
  return listScenes(projectId);
}

export function splitScene(projectId: string, sceneId: string, charOffset: number) {
  const p = getProject(projectId);
  const scene = getScene(sceneId);
  if (!p || !scene || scene.projectId !== projectId) throw new ApiError(404, "Scene not found");
  assertIdle(p);
  const before = scene.text[charOffset - 1] ?? "";
  const after = scene.text[charOffset] ?? "";
  if (!/\s/.test(before) && !/\s/.test(after)) throw bad("Place the cursor between two words. Splitting inside a word would change the spoken text.", "split_inside_word");
  if (findTags(scene.text).some((t) => charOffset > t.start && charOffset < t.end)) throw bad("That position is inside an audio tag. Choose a spot between words.", "split_inside_tag");
  const left = scene.text.slice(0, charOffset).trim();
  const right = scene.text.slice(charOffset).trim();
  if (countWords(left) < 1 || countWords(right) < 1) throw bad("Each half needs at least one spoken word. Place the cursor between words.");
  const wl = Math.max(1, countWords(left));
  const wr = Math.max(1, countWords(right));
  const dl = Math.max(800, Math.round((scene.durationMs * wl) / (wl + wr)));
  const dr = Math.max(800, scene.durationMs - dl);
  patchScene(sceneId, { text: left, durationMs: dl });
  insertSceneAfter(projectId, scene.idx, { text: right, durationMs: dr, visualPrompt: scene.visualPrompt, motion: scene.motion, transition: scene.transition === "cut" ? "crossfade" : scene.transition, styleOverride: scene.styleOverride });
  rebalanceToAudio(projectId);
  afterEdit(projectId);
  return listScenes(projectId);
}

export function mergeWithNext(projectId: string, sceneId: string) {
  const p = getProject(projectId);
  const scene = getScene(sceneId);
  if (!p || !scene || scene.projectId !== projectId) throw new ApiError(404, "Scene not found");
  assertIdle(p);
  const scenes = listScenes(projectId);
  const next = scenes[scene.idx + 1];
  if (!next) throw bad("There is no next scene to merge with.");
  patchScene(sceneId, { text: `${scene.text} ${next.text}`.replace(/\s+/g, " ").trim(), durationMs: scene.durationMs + next.durationMs });
  deleteSceneRow(next.id);
  normalizeSceneIndexes(projectId);
  rebalanceToAudio(projectId);
  afterEdit(projectId);
  return listScenes(projectId);
}

function rebalanceToAudio(projectId: string) {
  const p = getProject(projectId)!;
  if (!p.audio) return;
  const scenes = listScenes(projectId);
  const spans = reconcileScenes(scenes.map((s) => s.text), p.audio.words, p.audio.durationMs);
  if (spans) setSceneDurations(projectId, scenes.map((s, i) => ({ id: s.id, durationMs: spans[i].endMs - spans[i].startMs })));
}

export function reorderScenes(projectId: string, orderedIds: string[], unlockScript: boolean) {
  const p = getProject(projectId);
  if (!p) throw new ApiError(404, "Project not found");
  assertIdle(p);
  const scenes = listScenes(projectId);
  if (orderedIds.length !== scenes.length || !scenes.every((s) => orderedIds.includes(s.id))) throw bad("The new order must list every scene exactly once.");
  if (orderedIds.every((id, i) => scenes[i].id === id)) return scenes;
  if (p.keepScript && !unlockScript) throw conflict("Reordering changes the spoken order, which changes the script. Unlock the script to continue.", "script_locked");
  addScriptVersion(projectId, "reorder", "Before reordering scenes", p.scriptText);
  setSceneOrder(projectId, orderedIds);
  const reordered = listScenes(projectId);
  patchScene(reordered[0].id, { transition: "cut" });
  patchProject(projectId, { scriptText: recomposeScript(projectId, reordered, ""), keepScript: unlockScript ? false : p.keepScript });
  afterEdit(projectId);
  return listScenes(projectId);
}

export async function replaceSceneImage(projectId: string, sceneId: string, file: { name: string; bytes: Buffer }) {
  const p = getProject(projectId);
  const scene = getScene(sceneId);
  if (!p || !scene || scene.projectId !== projectId) throw new ApiError(404, "Scene not found");
  assertIdle(p);
  if (file.bytes.length > 30 * 1024 * 1024) throw bad("Image is larger than 30 MB.");
  let meta: Awaited<ReturnType<ReturnType<typeof sharp>["metadata"]>>;
  try {
    meta = await sharp(file.bytes).metadata();
  } catch {
    throw bad("That file is not a readable image (PNG, JPEG or WebP).");
  }
  if (!meta.width || !meta.height || !["png", "jpeg", "webp"].includes(meta.format ?? "")) throw bad("Use a PNG, JPEG or WebP image.");
  if (Math.min(meta.width, meta.height) < 540) throw bad(`Image is ${meta.width}×${meta.height}; at least 540px on the short side is needed for a sharp 1080p frame.`);
  ensureProjectDirs(projectId);
  const ext = meta.format === "jpeg" ? "jpg" : meta.format!;
  const rel = `images/${sceneId}-upload-${Date.now().toString(36)}.${ext}`;
  fs.writeFileSync(safeProjectPath(projectId, rel), file.bytes);
  const asset = addAsset({ projectId, kind: "image", relPath: rel, mime: `image/${meta.format}`, bytes: file.bytes.length, meta: { uploaded: true, originalName: path.basename(file.name), width: meta.width, height: meta.height, sceneId } });
  patchScene(sceneId, { imageAssetId: asset.id, imageHash: `uploaded:${asset.id}`, imageStatus: "ready", imageSource: "uploaded", error: null });
  const portrait = p.format === "9:16";
  afterEdit(projectId);
  return { asset, aspectWarning: portrait !== meta.height >= meta.width ? `The image is ${meta.height >= meta.width ? "portrait" : "landscape"} but the project is ${p.format}; it will be cropped to fill the frame.` : null };
}

/* ------------------------------- generation ------------------------------- */

export interface GenerationPlan {
  needsConfirmation: { language: boolean; voice: boolean };
  estimate: ReturnType<typeof estimateCost>;
  suggestedMaxSpendCents: number;
  ceilingCents: number;
  missingKeys: string[];
  blockers: string[];
}

export function planGeneration(projectId: string, opts: { onlySceneIds?: string[] } = {}): GenerationPlan {
  const p = getProject(projectId);
  if (!p) throw new ApiError(404, "Project not found");
  const settings = getSettings();
  const scenes = listScenes(projectId);
  const estimate = estimateCost({ project: p, scenes, settings, onlySceneIds: opts.onlySceneIds, includeAudio: !opts.onlySceneIds });
  const needsImages = scenes.some((s) => sceneNeedsImage(s, p, settings));
  const needsAudio = !opts.onlySceneIds && p.mode !== "audio" && !p.audio;
  const missingKeys: string[] = [];
  const blockers: string[] = [];
  if (!p.demo) {
    if (needsImages && !keyPresent("FAL_KEY")) missingKeys.push("FAL_KEY");
    if (needsAudio && !keyPresent("ELEVENLABS_API_KEY")) missingKeys.push("ELEVENLABS_API_KEY");
  }
  if (!scenes.length) blockers.push("Build the storyboard first.");
  else if (!verifyVerbatim(p.scriptText, scenes.map((s) => s.text)).ok) blockers.push("The storyboard no longer matches the script. Rebuild it first.");
  // Language and voice are never assumed. A project that already has narration has, by definition, used one.
  const used = Boolean(p.audio);
  const needsLanguage = !p.options.languageConfirmed && !used;
  const needsVoice = p.mode !== "audio" && !p.options.voiceConfirmed && !used;
  if (needsLanguage) blockers.push("Confirm the content language before generating.");
  if (needsVoice) blockers.push("Choose and confirm the narration voice before generating.");
  if (!p.demo && p.mode !== "audio" && !needsVoice && !(p.options.voiceId || settings.voice.defaultVoiceId[p.language])) blockers.push("Choose a voice.");
  if (p.mode === "audio" && !p.source.audioAssetId) blockers.push("Upload the audio file.");
  return {
    needsConfirmation: { language: needsLanguage, voice: needsVoice },
    estimate,
    suggestedMaxSpendCents: p.demo ? 0 : suggestedMaxSpendCents(estimate.totalUsd, settings),
    ceilingCents: toCents(settings.limits.maxSpendPerVideoUsd),
    missingKeys,
    blockers,
  };
}

export function startGeneration(projectId: string, maxSpendCents: number | null, batchId: string | null = null) {
  const p = getProject(projectId);
  if (!p) throw new ApiError(404, "Project not found");
  if (activeJobFor(projectId)) throw conflict("A job is already queued or running for this project.", "busy");
  const plan = planGeneration(projectId);
  if (plan.blockers.length || plan.missingKeys.length) {
    const messages = [...plan.blockers];
    if (plan.missingKeys.length) messages.push(`Missing credentials: ${plan.missingKeys.join(", ")}. Add them to .env and restart, or switch the project to DEMO mode.`);
    throw bad(messages.join(" "), plan.blockers.length ? "blocked" : "missing_key");
  }
  const cap = p.demo ? 0 : maxSpendCents ?? p.options.maxSpendCents;
  if (!p.demo) {
    if (cap == null) throw bad("Set a maximum spend before generating.", "max_spend_required");
    if (cap < toCents(plan.estimate.totalUsd)) throw bad(`Maximum spend (${cap}¢) is below the estimated cost (${toCents(plan.estimate.totalUsd)}¢).`, "max_spend_low");
    if (cap > plan.ceilingCents) throw bad(`Maximum spend exceeds the per-video ceiling of ${plan.ceilingCents}¢ set in Settings.`, "max_spend_ceiling");
  }
  patchProject(projectId, {
    status: "generating_audio",
    error: null,
    options: { ...p.options, maxSpendCents: cap ?? null },
    costs: { ...p.costs, estimate: plan.estimate },
  });
  return createJob({ projectId, type: "produce", maxSpendCents: cap, batchId, payload: { estimateUsd: plan.estimate.totalUsd } });
}

export function regenerateScene(projectId: string, sceneId: string, maxSpendCents: number | null) {
  const p = getProject(projectId);
  const scene = getScene(sceneId);
  if (!p || !scene || scene.projectId !== projectId) throw new ApiError(404, "Scene not found");
  if (activeJobFor(projectId)) throw conflict("A job is already queued or running for this project.", "busy");
  if (scene.imageSource === "uploaded") throw bad("This scene uses an uploaded image. Remove or replace it instead of regenerating.");
  const settings = getSettings();
  const imageUsd = imageCostPerImageUsd(imageModelFor(p, settings), settings.prices.imageUsd);
  const cap = p.demo ? 0 : maxSpendCents ?? toCents(Math.max(imageUsd * 1.5, 0.1));
  if (!p.demo) {
    if (!keyPresent("FAL_KEY")) throw bad("Missing credentials: FAL_KEY.", "missing_key");
    if (cap < toCents(imageUsd)) throw bad("Maximum spend is below the estimated cost of one image.", "max_spend_low");
  }
  patchScene(sceneId, { seedBump: scene.seedBump + 1, imageStatus: "stale", error: null });
  return createJob({ projectId, type: "regenerate_scene", maxSpendCents: cap, payload: { sceneIds: [sceneId] } });
}

export function cancelActiveJob(projectId: string) {
  const job = activeJobFor(projectId);
  if (!job) throw conflict("There is no active job to cancel.");
  requestCancel(job.id);
  const fresh = getJob(job.id);
  if (fresh?.status === "cancelled") patchProject(projectId, { status: "cancelled" });
  return getJob(job.id)!;
}

/* --------------------------------- bundle --------------------------------- */

export function toCard(p: Project) {
  const scenes = listScenes(p.id);
  return {
    sceneCount: scenes.length,
    previewAssetId: p.thumbnailAssetId ?? scenes.find((s) => s.imageAssetId)?.imageAssetId ?? null,
    id: p.id,
    title: p.title,
    mode: p.mode,
    status: p.status,
    language: p.language,
    style: p.style,
    format: p.format,
    demo: p.demo,
    thumbnailAssetId: p.thumbnailAssetId,
    durationMs: p.finalDurationMs,
    targetSeconds: p.targetSeconds,
    actualCostUsd: p.costs.actual?.totalUsd ?? null,
    estimateUsd: p.costs.estimate?.totalUsd ?? null,
    hasVideo: Boolean(p.render),
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

export function listCards(q?: string) {
  return listProjects({ q }).map(toCard);
}

export function getBundle(projectId: string) {
  const db = getDb();
  const project = getProject(projectId, db);
  if (!project) throw new ApiError(404, "Project not found");
  const settings = getSettings(db);
  const scenes = listScenes(projectId, db);
  const job = activeJobFor(projectId, db);
  const lastJob = lastJobFor(projectId, db);
  const shownJob = job ?? lastJob;
  const steps = deriveSteps({ project, scenes, settings, activeJob: job, lastJob });
  const styles = customStylesFor(project, scenes);
  const verbatim = verifyVerbatim(project.scriptText, scenes.map((s) => s.text));
  const assets = listAssets(projectId, undefined, db)
    .filter((a) => ["image", "music", "thumbnail", "video", "srt", "manifest", "zip", "audio", "audio-normalized", "waveform", "document", "reference"].includes(a.kind))
    .map((a) => ({ id: a.id, kind: a.kind, mime: a.mime, bytes: a.bytes, relPath: a.relPath, meta: a.meta, createdAt: a.createdAt }));
  const voiceModel = project.options.voiceModel || settings.models.voice;
  const caps = settings.voiceModels[voiceModel] ?? { supportsTags: false, supportsAlignment: false, note: "" };
  const sceneNeeds: Record<string, boolean> = {};
  for (const s of scenes) sceneNeeds[s.id] = sceneNeedsImage(s, project, settings);
  const plan = scenes.length ? planGeneration(projectId) : null;
  const wpm = settingsWpm(settings, project.language);
  return {
    project: { ...project, steps },
    /** User-added styles this project uses; the editor registers them so the player can resolve them. */
    styles,
    scenes,
    assets,
    job: shownJob,
    activeJob: job,
    jobSteps: shownJob ? listJobSteps(shownJob.id, db) : [],
    logs: shownJob ? listLogs(shownJob.id, 40, db) : [],
    versions: listScriptVersions(projectId, db).map((v) => ({ id: v.id, kind: v.kind, label: v.label, createdAt: v.createdAt, words: countWords(v.text) })),
    verbatim,
    plan,
    nextAction: nextActionFor(project, scenes, steps),
    sceneNeeds,
    tagWarnings: tagWarnings(project.scriptText, project.demo ? false : caps.supportsTags, project.demo ? "the DEMO system voice" : voiceModel),
    voice: { model: voiceModel, supportsTags: project.demo ? false : caps.supportsTags, supportsAlignment: caps.supportsAlignment, note: caps.note },
    speaking: { wpm, estimatedMs: estimateSpeakingMs(project.scriptText, wpm), words: countWords(project.scriptText), targetSeconds: project.targetSeconds },
    worker: (() => {
      const w = getWorkerStatus(db);
      return { alive: Boolean(w?.alive), running: w?.running ?? 0 };
    })(),
    keys: keyStatus(),
    settings: {
      fps: settings.output.fps,
      musicDuckLevel: settings.output.musicDuckLevel,
      grain: settings.output.grain,
      imageModel: imageModelFor(project, settings),
      defaultImageModel: settings.models.image,
      imageUsd: imageCostPerImageUsd(imageModelFor(project, settings), settings.prices.imageUsd),
      maxSpendPerVideoUsd: settings.limits.maxSpendPerVideoUsd,
    },
  };
}

export function getAssetForProject(projectId: string, assetId: string) {
  const asset = getAsset(assetId);
  if (!asset || asset.projectId !== projectId) return null;
  return asset;
}

export function sceneImageNeedsGeneration(projectId: string) {
  const p = getProject(projectId);
  if (!p) return 0;
  const settings = getSettings();
  return listScenes(projectId).filter((s) => sceneNeedsImage(s, p, settings)).length;
}

