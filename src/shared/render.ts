import { groupPhrases } from "./captions";
import { fastHash, spokenText } from "./script";
import { buildImagePrompt, findPreset, getPreset, isBuiltinStyle, resolveCaptionStyle, styleFingerprint, type CaptionTreatment, type StylePreset } from "./styles";
import type {
  AppSettings,
  Format,
  Language,
  Motion,
  Project,
  Scene,
  StyleId,
  Transition,
  WordTiming,
} from "./types";

export const DIMENSIONS: Record<Format, { width: number; height: number }> = {
  "9:16": { width: 1080, height: 1920 },
  "16:9": { width: 1920, height: 1080 },
};

export interface RenderScene {
  id: string;
  index: number;
  startFrame: number;
  durationFrames: number;
  imageUrl: string | null;
  motion: Motion;
  transition: Transition;
  transitionFrames: number;
  text: string;
  styleId: StyleId;
  seed: number;
}

export interface RenderProps {
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  styleId: StyleId;
  scenes: RenderScene[];
  words: WordTiming[];
  captions: { treatment: CaptionTreatment | null; visible: boolean };
  hookTitle: string | null;
  narrationUrl: string | null;
  musicUrl: string | null;
  musicVolume: number;
  baseUrl: string;
  safeArea: boolean;
  demoBadge: boolean;
  /** Multiplier for the film-grain overlay. 0 turns it off. */
  grainScale?: number;
  /** User-added styles this video uses, so the player and the renderer can resolve them. */
  styles?: Record<string, StylePreset>;
  /** For locale-aware caption casing (Turkish İ/ı). */
  language?: Language;
}

/** The user-added presets a project uses (its style and any per-scene overrides). */
export function customStylesFor(project: Pick<Project, "style">, scenes: Pick<Scene, "styleOverride">[]): Record<string, StylePreset> {
  const out: Record<string, StylePreset> = {};
  for (const id of new Set([project.style, ...scenes.map((s) => s.styleOverride).filter((x): x is string => Boolean(x))])) {
    if (isBuiltinStyle(id)) continue;
    const p = findPreset(id);
    if (p) out[id] = p;
  }
  return out;
}

export interface MediaResolver {
  image: (assetId: string) => string;
  narration: () => string | null;
  music: () => string | null;
  baseUrl: string;
}

export function msToFrames(ms: number, fps: number) {
  return Math.round((ms / 1000) * fps);
}

export function sceneSeed(project: Pick<Project, "options">, scene: Pick<Scene, "id"> & { seedBump?: number }) {
  return (project.options.styleBible.seedBase * 1000 + (scene.seedBump ?? 0) * 7919 + parseInt(fastHash(scene.id).slice(-4), 16)) % 2147483647;
}

export function buildRenderProps(args: {
  project: Project;
  scenes: Scene[];
  settings: AppSettings;
  media: MediaResolver;
  safeArea?: boolean;
  captionsVisible?: boolean;
}): RenderProps {
  const { project, scenes, settings, media } = args;
  const fps = settings.output.fps;
  const dims = DIMENSIONS[project.format];
  const frames: { start: number; dur: number }[] = [];
  let cursor = 0;
  scenes.forEach((s, i) => {
    const isLast = i === scenes.length - 1;
    const start = cursor;
    const endMs = scenes.slice(0, i + 1).reduce((a, x) => a + x.durationMs, 0);
    const end = isLast ? Math.max(msToFrames(endMs, fps), start + 1) : msToFrames(endMs, fps);
    frames.push({ start, dur: Math.max(1, end - start) });
    cursor = end;
  });
  const durationInFrames = Math.max(1, cursor);

  const words = project.audio?.words ?? [];
  const treatment = resolveCaptionStyle(project.options.captionStyle, project.style, project.options.captionLook);

  return {
    width: dims.width,
    height: dims.height,
    fps,
    durationInFrames,
    styleId: project.style,
    scenes: scenes.map((s, i) => {
      const styleId = s.styleOverride ?? project.style;
      const sp = getPreset(styleId);
      return {
        id: s.id,
        index: i,
        startFrame: frames[i].start,
        durationFrames: frames[i].dur,
        imageUrl: s.imageAssetId ? media.image(s.imageAssetId) : null,
        motion: s.motion,
        transition: i === 0 ? "cut" : s.transition,
        transitionFrames: i === 0 || s.transition === "cut" || s.transition === "dip" ? 0 : Math.min(sp.transition.frames, Math.floor(frames[i].dur / 2)),
        text: s.text,
        styleId,
        seed: sceneSeed(project, s),
      };
    }),
    words,
    captions: { treatment, visible: args.captionsVisible ?? true },
    hookTitle: project.options.hookTitle ? project.title : null,
    narrationUrl: media.narration(),
    musicUrl: project.options.music.enabled ? media.music() : null,
    musicVolume: settings.output.musicDuckLevel,
    baseUrl: media.baseUrl,
    safeArea: args.safeArea ?? false,
    styles: customStylesFor(project, scenes),
    language: project.language,
    demoBadge: project.demo,
    grainScale: settings.output.grain ?? 0.2,
  };
}

/** Piecewise music volume: low under speech, a touch higher in gaps, with fades at both ends. */
export function musicVolumeAt(
  frame: number,
  fps: number,
  durationInFrames: number,
  words: WordTiming[],
  level: number,
): number {
  const t = (frame / fps) * 1000;
  let speaking = false;
  for (const w of words) {
    if (t >= w.startMs - 120 && t <= w.endMs + 220) {
      speaking = true;
      break;
    }
    if (w.startMs > t + 400) break;
  }
  const base = speaking ? level : Math.min(1, level * 1.9);
  const fadeIn = Math.min(1, frame / (fps * 1.2));
  const fadeOut = Math.min(1, (durationInFrames - frame) / (fps * 1.5));
  return base * Math.max(0, Math.min(fadeIn, fadeOut));
}

export function imageHashFor(args: {
  scene: Pick<Scene, "id" | "visualPrompt" | "styleOverride" | "imageSource" | "imageAssetId"> & { seedBump?: number };
  project: Pick<Project, "style" | "options" | "format" | "demo">;
  modelId: string;
}): string {
  const { scene, project, modelId } = args;
  if (scene.imageSource === "uploaded" && scene.imageAssetId) return `uploaded:${scene.imageAssetId}`;
  const style = scene.styleOverride ?? project.style;
  const { prompt, negative } = buildImagePrompt({
    visualPrompt: scene.visualPrompt,
    presetId: style,
    bible: project.options.styleBible,
    format: project.format,
  });
  const seed = sceneSeed(project, scene);
  const refs = project.options.styleBible.referenceAssetIds.join(",");
  const parts = [project.demo ? "demo" : modelId, prompt, negative, seed, refs, project.format];
  // Placeholder art also depends on a custom style's palette. Built-in styles add nothing, so their hashes never move.
  const fp = project.demo ? styleFingerprint(style, "image-demo") : "";
  if (fp) parts.push(fp);
  return fastHash(parts.join("|"));
}

export function audioHashFor(args: {
  script: string;
  voiceId: string;
  model: string;
  provider: string;
}): string {
  return fastHash([args.provider, args.model, args.voiceId, spokenText(args.script)].join("|"));
}

/** Bump when the composition or render settings change in a way that makes old renders outdated. */
export const RENDER_VERSION = 2;

export function renderHashFor(project: Project, scenes: Scene[], settings: AppSettings): string {
  const parts = [
    `v${RENDER_VERSION}`,
    project.format,
    project.style,
    project.options.captionStyle,
    project.options.hookTitle ? project.title : "",
    project.options.music.enabled ? project.options.music.assetId ?? "" : "",
    settings.output.fps,
    settings.output.crf,
    project.audio?.scriptHash ?? "",
    fastHash(JSON.stringify(project.audio?.words.map((w) => [w.text, w.startMs, w.endMs]) ?? [])),
    scenes
      .map((s) => [s.id, s.durationMs, s.imageAssetId, s.imageHash, s.motion, s.transition, s.styleOverride ?? ""].join(":"))
      .join("|"),
  ];
  // Added only when used, so videos made before these options existed keep their hash.
  const look = project.options.captionLook ?? {};
  if (Object.keys(look).length) parts.push(`look=${fastHash(JSON.stringify(Object.entries(look).sort()))}`);
  const custom = [project.style, ...scenes.map((s) => s.styleOverride ?? "")].filter((id) => id && !isBuiltinStyle(id));
  if (custom.length) parts.push([...new Set(custom)].map((id) => `${id}=${styleFingerprint(id, "render")}`).join(","));
  return fastHash(parts.join("#"));
}

export function phrasesFor(words: WordTiming[]) {
  return groupPhrases(words);
}
