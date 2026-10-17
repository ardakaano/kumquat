import { fastHash } from "./script";
import { STYLE_IDS, type BuiltinStyleId, type CaptionFont, type CaptionLook, type CaptionSize, type CaptionStyle, type Language, type Motion, type StyleBible, type StyleId, type TextCase, type Transition } from "./types";

export interface CaptionTreatment {
  style: Exclude<CaptionStyle, "auto" | "off">;
  /** "sans" is Inter (the name older presets use). */
  font: CaptionFont | "sans";
  uppercase: boolean;
  /** Overrides `uppercase` when set. */
  textCase?: TextCase;
  /** How text stays readable without a background box. Defaults to a soft shadow when there is no box. */
  effect?: "none" | "shadow" | "outline";
  outlineColor?: string;
  weight: number;
  color: string;
  highlight: string;
  plate: string | null;
  plateOpacity: number;
  sizeRatio: number;
  position: "lower-third" | "center-low";
}

export interface StylePreset {
  id: StyleId;
  name: string;
  tagline: string;
  palette: { paper: string; ink: string; accent: string; accent2: string; muted: string };
  promptScaffold: string;
  negativePrompt: string;
  texture: { grain: number; paper: number; registrationDriftPx: number };
  caption: CaptionTreatment;
  transition: { kind: Transition; frames: number };
  motionDefaults: Motion[];
  motionIntensity: number;
  /** Set on styles the user added. Built-in styles have neither field. */
  custom?: boolean;
  /** The built-in style whose placeholder-art generator and defaults a custom style starts from. */
  basedOn?: BuiltinStyleId;
  source?: StyleSource;
  createdAt?: number;
  updatedAt?: number;
}

export type StyleSource = "text" | "ai" | "json" | "duplicate" | "image";

export const STYLE_PRESETS: Record<BuiltinStyleId, StylePreset> = {
  "sketchy-halftone": {
    id: "sketchy-halftone",
    name: "Sketchy Halftone",
    tagline: "Hand-inked editorial illustration with stipple and halftone on warm paper.",
    palette: { paper: "#EEE5D3", ink: "#1C1B20", accent: "#D4553B", accent2: "#E7B24A", muted: "#9B8F7B" },
    promptScaffold:
      "expressive hand-inked editorial illustration, stipple shading and coarse halftone dots, warm off-white paper, characterful silhouettes, loose confident linework, one restrained spot color, minimal gradients, generous negative space in the lower third",
    negativePrompt: "photorealistic, 3d render, glossy, neon, text, watermark, lettering, logos, busy background",
    texture: { grain: 0.5, paper: 0.55, registrationDriftPx: 0 },
    caption: {
      style: "phrase",
      font: "sans",
      uppercase: false,
      weight: 600,
      color: "#F7F1E4",
      highlight: "#F2B84B",
      plate: "#1C1B20",
      plateOpacity: 0.74,
      sizeRatio: 0.056,
      position: "lower-third",
    },
    transition: { kind: "crossfade", frames: 12 },
    motionDefaults: ["zoom-in", "pan-left", "zoom-out", "pan-right"],
    motionIntensity: 1,
  },
  "risograph-editorial": {
    id: "risograph-editorial",
    name: "Risograph Editorial",
    tagline: "Two or three ink colors, slight misregistration, printed-paper texture, bold negative space.",
    palette: { paper: "#F2EDE1", ink: "#2B3FD6", accent: "#FF5E7E", accent2: "#FFC53D", muted: "#9AA0C4" },
    promptScaffold:
      "risograph print illustration, limited ink palette of fluorescent pink and cobalt blue on cream paper, overprint multiply blending, slight registration drift, grainy ink texture, bold flat shapes, large areas of negative space",
    negativePrompt: "photorealistic, gradients, soft shadows, 3d, text, watermark, lettering, more than three colors",
    texture: { grain: 0.7, paper: 0.45, registrationDriftPx: 5 },
    caption: {
      style: "word",
      font: "sans",
      uppercase: true,
      weight: 800,
      color: "#F2EDE1",
      highlight: "#FF5E7E",
      plate: "#2B3FD6",
      plateOpacity: 0.92,
      sizeRatio: 0.064,
      position: "center-low",
    },
    transition: { kind: "slide", frames: 10 },
    motionDefaults: ["pan-up", "zoom-in", "pan-right", "drift"],
    motionIntensity: 1.1,
  },
  "vintage-engraving": {
    id: "vintage-engraving",
    name: "Vintage Engraving",
    tagline: "Crosshatching and etched contours with the finish of a historic magazine plate.",
    palette: { paper: "#E8DEC6", ink: "#2F271E", accent: "#8C3B2A", accent2: "#C0A15B", muted: "#8E8168" },
    promptScaffold:
      "antique steel engraving illustration, fine crosshatching and etched contours, sepia ink on aged parchment, elegant historic magazine plate, dramatic yet restrained composition, high detail line work, quiet empty sky or ground at the bottom",
    negativePrompt: "color photo, modern, glossy, neon, 3d render, text, watermark, lettering, cartoon",
    texture: { grain: 0.4, paper: 0.7, registrationDriftPx: 0 },
    caption: {
      style: "classic",
      font: "sans",
      uppercase: false,
      weight: 500,
      color: "#F5ECD6",
      highlight: "#E3C77B",
      plate: "#2F271E",
      plateOpacity: 0.7,
      sizeRatio: 0.05,
      position: "lower-third",
    },
    transition: { kind: "dip", frames: 14 },
    motionDefaults: ["zoom-out", "pan-down", "zoom-in", "drift"],
    motionIntensity: 0.85,
  },
  "minimal-illustrated": {
    id: "minimal-illustrated",
    name: "Minimal Illustrated",
    tagline: "Flat shapes, clean lines, considered composition and a restrained palette.",
    palette: { paper: "#EAE3D6", ink: "#1F2D46", accent: "#E0674F", accent2: "#8FA89A", muted: "#B9AE9B" },
    promptScaffold:
      "minimal flat vector illustration, simple geometric shapes, clean confident lines, restrained muted palette of navy, coral, sage and sand, considered composition, plenty of negative space, no gradients",
    negativePrompt: "photorealistic, texture noise, gradients, 3d, busy, text, watermark, lettering",
    texture: { grain: 0.25, paper: 0.2, registrationDriftPx: 0 },
    caption: {
      style: "phrase",
      font: "sans",
      uppercase: false,
      weight: 600,
      color: "#FFFFFF",
      highlight: "#F4A896",
      plate: "#1F2D46",
      plateOpacity: 0.82,
      sizeRatio: 0.052,
      position: "lower-third",
    },
    transition: { kind: "crossfade", frames: 9 },
    motionDefaults: ["zoom-in", "pan-right", "zoom-out", "pan-left"],
    motionIntensity: 0.9,
  },
};

/* ------------------------------ style registry ------------------------------ */
// Built-in styles live in code. Styles the user adds live in the database; the server resolves them through a
// loader, and the browser (editor, Remotion player and renderer) registers the ones it was sent.

const registered = new Map<string, StylePreset>();
let loader: ((id: string) => StylePreset | null) | null = null;

export function isBuiltinStyle(id: string): id is BuiltinStyleId {
  return (STYLE_IDS as readonly string[]).includes(id);
}

/** Server only: resolve custom styles straight from the database. */
export function setStyleLoader(fn: ((id: string) => StylePreset | null) | null) {
  loader = fn;
}

/** Browser and renderer: make custom styles that came from the server resolvable. */
export function registerStyles(list: Iterable<StylePreset> | Record<string, StylePreset> | null | undefined) {
  if (!list) return;
  const items = Symbol.iterator in Object(list) ? (list as Iterable<StylePreset>) : Object.values(list as Record<string, StylePreset>);
  for (const s of items) if (s && !isBuiltinStyle(s.id)) registered.set(s.id, s);
}

export function unregisterStyle(id: string) {
  registered.delete(id);
}

/** The preset for an id, or null when no such style exists (deleted, or never registered here). */
export function findPreset(id: StyleId): StylePreset | null {
  if (isBuiltinStyle(id)) return STYLE_PRESETS[id];
  return loader?.(id) ?? registered.get(id) ?? null;
}

/** Always returns a preset; an unknown id falls back to Sketchy Halftone. */
export function getPreset(id: StyleId): StylePreset {
  return findPreset(id) ?? STYLE_PRESETS["sketchy-halftone"];
}

/** The built-in generator used for placeholder (DEMO) art. */
export function artKindOf(preset: StylePreset): BuiltinStyleId {
  return isBuiltinStyle(preset.id) ? preset.id : (preset.basedOn ?? "minimal-illustrated");
}

/**
 * Changes to a custom style that affect pictures or the finished video. Empty for built-in styles, so adding this
 * to hashes never invalidates work made with them.
 */
export function styleFingerprint(id: StyleId, part: "image-demo" | "render"): string {
  if (isBuiltinStyle(id)) return "";
  const p = findPreset(id);
  if (!p) return `missing:${id}`;
  const fields = part === "image-demo" ? [p.palette, p.basedOn] : [p.palette, p.caption, p.texture, p.transition, p.motionIntensity];
  return fastHash(JSON.stringify(fields));
}

export function defaultStyleBible(presetId: StyleId): StyleBible {
  return { presetId, characterNotes: "", extraPrompt: "", referenceAssetIds: [], seedBase: 1 };
}

export function buildImagePrompt(args: {
  visualPrompt: string;
  presetId: StyleId;
  /** Use this preset instead of looking the id up (unsaved styles in the editor). */
  preset?: StylePreset;
  bible?: Pick<StyleBible, "characterNotes" | "extraPrompt"> | null;
  format: "9:16" | "16:9";
}): { prompt: string; negative: string } {
  const preset = args.preset ?? getPreset(args.presetId);
  const framing =
    args.format === "9:16"
      ? "vertical 9:16 composition, key subject in the upper two thirds, leave the lower third calm for subtitles"
      : "horizontal 16:9 composition, key subject centered, leave the bottom band calm for subtitles";
  const parts = [
    args.visualPrompt.trim(),
    preset.promptScaffold,
    args.bible?.characterNotes?.trim(),
    args.bible?.extraPrompt?.trim(),
    framing,
  ].filter(Boolean);
  return { prompt: parts.join(". "), negative: preset.negativePrompt };
}

export const CAPTION_SIZE_RATIO: Record<CaptionSize, number> = { s: 0.042, m: 0.05, l: 0.058, xl: 0.068 };

/** The caption design for a video: the style's treatment, then the project's own look on top. */
export function resolveCaptionStyle(requested: CaptionStyle, presetId: StyleId, look: CaptionLook = {}, preset?: StylePreset): CaptionTreatment | null {
  if (requested === "off") return null;
  const p = preset ?? getPreset(presetId);
  const t: CaptionTreatment = { ...p.caption, style: requested === "auto" ? p.caption.style : requested };
  if (look.font) t.font = look.font;
  if (look.textCase) {
    t.textCase = look.textCase;
    t.uppercase = look.textCase === "upper";
  }
  if (look.weight) t.weight = look.weight;
  if (look.color) t.color = look.color;
  if (look.highlight) t.highlight = look.highlight;
  if (look.background === "none") t.plate = null;
  else if (look.plate) t.plate = look.plate;
  else if (look.background === "box" && !t.plate) t.plate = p.palette.ink;
  if (look.plateOpacity !== undefined) t.plateOpacity = look.plateOpacity;
  if (look.effect) t.effect = look.effect;
  if (look.outlineColor) t.outlineColor = look.outlineColor;
  if (look.size) t.sizeRatio = CAPTION_SIZE_RATIO[look.size];
  if (look.position) t.position = look.position;
  return t;
}

export function textCaseOf(t: Pick<CaptionTreatment, "textCase" | "uppercase" | "font">): TextCase {
  return t.textCase ?? (t.uppercase ? "upper" : "as-written");
}

/** Locale-aware casing, so Turkish gets İ/ı right (“istanbul” → “İSTANBUL”, “IŞIK” → “ışık”). */
export function applyCase(text: string, textCase: TextCase, language: Language): string {
  const locale = language === "tr" ? "tr-TR" : "en-US";
  if (textCase === "upper") return text.toLocaleUpperCase(locale);
  if (textCase === "lower") return text.toLocaleLowerCase(locale);
  if (textCase === "title") return text.replace(/(^|[\s“"(«‘'-])(\p{L})/gu, (_m, pre: string, ch: string) => pre + ch.toLocaleUpperCase(locale));
  return text;
}
