import type { CaptionStyle, Motion, StyleBible, StyleId, Transition } from "./types";

export interface CaptionTreatment {
  style: Exclude<CaptionStyle, "auto" | "off">;
  font: "sans";
  uppercase: boolean;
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
}

export const STYLE_PRESETS: Record<StyleId, StylePreset> = {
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

export function getPreset(id: StyleId): StylePreset {
  return STYLE_PRESETS[id] ?? STYLE_PRESETS["sketchy-halftone"];
}

export function defaultStyleBible(presetId: StyleId): StyleBible {
  return { presetId, characterNotes: "", extraPrompt: "", referenceAssetIds: [], seedBase: 1 };
}

export function buildImagePrompt(args: {
  visualPrompt: string;
  presetId: StyleId;
  bible?: Pick<StyleBible, "characterNotes" | "extraPrompt"> | null;
  format: "9:16" | "16:9";
}): { prompt: string; negative: string } {
  const preset = getPreset(args.presetId);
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

export function resolveCaptionStyle(
  requested: CaptionStyle,
  presetId: StyleId,
): CaptionTreatment | null {
  if (requested === "off") return null;
  const base = getPreset(presetId).caption;
  if (requested === "auto") return base;
  return { ...base, style: requested };
}
