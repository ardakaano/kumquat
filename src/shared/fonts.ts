import type { CaptionFont } from "./types";

const LATIN =
  "U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD";
const LATIN_EXT =
  "U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF";

export interface FontFile {
  file: string;
  range: string;
  weight: string;
}

export interface FontInfo {
  label: string;
  family: string;
  /** CSS font-family value with fallbacks. */
  stack: string;
  /** Weights the files really contain; anything else is snapped to the nearest one. */
  weights: number[];
  note: string;
  files: FontFile[];
}

const variable = (slug: string, min: number, max: number): FontFile[] => [
  { file: `${slug}-latin-wght-normal.woff2`, range: LATIN, weight: `${min} ${max}` },
  { file: `${slug}-latin-ext-wght-normal.woff2`, range: LATIN_EXT, weight: `${min} ${max}` },
];
const fixed = (slug: string, weights: number[]): FontFile[] =>
  weights.flatMap((w) => [
    { file: `${slug}-latin-${w}-normal.woff2`, range: LATIN, weight: String(w) },
    { file: `${slug}-latin-ext-${w}-normal.woff2`, range: LATIN_EXT, weight: String(w) },
  ]);

/** Caption fonts bundled with Frameflow (SIL OFL). All cover Turkish (ı İ ğ ş ç ö ü). */
export const FONTS: Record<CaptionFont, FontInfo> = {
  inter: { label: "Inter", family: "Inter", stack: 'Inter, -apple-system, "Helvetica Neue", Arial, sans-serif', weights: [400, 500, 600, 700, 800, 900], note: "Neutral, very readable sans.", files: variable("inter", 100, 900) },
  montserrat: { label: "Montserrat", family: "Montserrat", stack: 'Montserrat, Inter, Arial, sans-serif', weights: [400, 500, 600, 700, 800, 900], note: "Geometric and bold; the classic short-video look.", files: variable("montserrat", 100, 900) },
  playfair: { label: "Playfair Display", family: "Playfair Display", stack: '"Playfair Display", Georgia, serif', weights: [400, 500, 600, 700, 800, 900], note: "High-contrast editorial serif.", files: variable("playfair-display", 400, 900) },
  lora: { label: "Lora", family: "Lora", stack: 'Lora, Georgia, serif', weights: [400, 500, 600, 700], note: "Calm book serif for longer reading.", files: variable("lora", 400, 700) },
  bebas: { label: "Bebas Neue", family: "Bebas Neue", stack: '"Bebas Neue", Impact, "Arial Narrow", sans-serif', weights: [400], note: "Tall condensed capitals; always reads as ALL CAPS.", files: fixed("bebas-neue", [400]) },
  courier: { label: "Courier Prime", family: "Courier Prime", stack: '"Courier Prime", "Courier New", monospace', weights: [400, 700], note: "Typewriter, documentary feel.", files: fixed("courier-prime", [400, 700]) },
  caveat: { label: "Caveat", family: "Caveat", stack: 'Caveat, "Comic Sans MS", cursive', weights: [400, 500, 600, 700], note: "Handwritten; best large and short.", files: variable("caveat", 400, 700) },
};

/** "sans" is the name older presets use for Inter. */
export function fontOf(font: CaptionFont | "sans" | undefined): FontInfo {
  return FONTS[font && font !== "sans" ? font : "inter"] ?? FONTS.inter;
}

export function snapWeight(font: CaptionFont | "sans" | undefined, weight: number): number {
  const w = fontOf(font).weights;
  return w.reduce((best, x) => (Math.abs(x - weight) < Math.abs(best - weight) ? x : best), w[0]);
}

export const ALL_FONT_FILES: (FontFile & { family: string })[] = Object.values(FONTS).flatMap((f) => f.files.map((x) => ({ ...x, family: f.family })));
