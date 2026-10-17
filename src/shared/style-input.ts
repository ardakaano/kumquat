import { z } from "zod";
import { detectLanguage } from "./language";
import { STYLE_PRESETS, isBuiltinStyle, type StylePreset, type StyleSource } from "./styles";
import { CAPTION_FONTS, MOTIONS, STYLE_IDS, TEXT_CASES, TRANSITIONS, type BuiltinStyleId, type CaptionLook } from "./types";

/* ---------------------------------- schema ---------------------------------- */
// What a user may write. Everything except `name` and `prompt` is optional and inherits from `basedOn`.
// The long field names used in exports (promptScaffold, negativePrompt, motionDefaults) are accepted too, so an
// exported style imports back unchanged.

const hex = z
  .string()
  .trim()
  .regex(/^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "use a hex colour such as #EEE5D3")
  .transform((v) => {
    const h = v.replace(/^#/, "").toUpperCase();
    return `#${h.length === 3 ? h.split("").map((c) => c + c).join("") : h}`;
  });

const PaletteInput = z.object({ paper: hex, ink: hex, accent: hex, accent2: hex, muted: hex }).partial();
const CaptionInput = z
  .object({
    style: z.enum(["phrase", "word", "classic"]),
    font: z.enum([...CAPTION_FONTS, "sans"]),
    textCase: z.enum(TEXT_CASES),
    effect: z.enum(["none", "shadow", "outline"]),
    outlineColor: hex,
    uppercase: z.boolean(),
    weight: z.number().int().min(300).max(900),
    color: hex,
    highlight: hex,
    plate: hex.nullable(),
    plateOpacity: z.number().min(0).max(1),
    sizeRatio: z.number().min(0.03).max(0.09),
    position: z.enum(["lower-third", "center-low"]),
  })
  .partial();

export const StyleInputSchema = z.object({
  id: z.string().optional(),
  name: z.string({ error: "name is required" }).trim().min(2, "name needs at least 2 characters").max(60, "name is at most 60 characters"),
  tagline: z.string().trim().max(200).optional(),
  prompt: z
    .string({ error: "prompt is required: describe the medium, line, texture and colours the image model should use" })
    .trim()
    .min(10, "prompt is too short: describe the medium, line, texture and colours")
    .max(1200, "prompt is at most 1200 characters"),
  negative: z.string().trim().max(600).optional(),
  basedOn: z.enum(STYLE_IDS, { error: `basedOn must be one of ${STYLE_IDS.join(", ")}` }).optional(),
  palette: PaletteInput.optional(),
  caption: CaptionInput.optional(),
  texture: z.object({ grain: z.number().min(0).max(1), paper: z.number().min(0).max(1), registrationDriftPx: z.number().min(0).max(12) }).partial().optional(),
  transition: z.object({ kind: z.enum(TRANSITIONS), frames: z.number().int().min(0).max(30) }).partial().optional(),
  motion: z.array(z.enum(MOTIONS)).min(1).max(8).optional(),
  motionIntensity: z.number().min(0.5).max(1.5).optional(),
});
export type StyleInput = z.input<typeof StyleInputSchema>;

const ALIASES: Record<string, string> = { promptScaffold: "prompt", negativePrompt: "negative", motionDefaults: "motion", description: "tagline" };
/** Fields of an exported preset that are not inputs; silently dropped on import. */
const EXPORT_ONLY = new Set(["custom", "source", "createdAt", "updatedAt", "$schema", "frameflowStyle"]);
const KNOWN = new Set(Object.keys(StyleInputSchema.shape));

export class StyleInputError extends Error {
  constructor(public issues: string[]) {
    super(issues.join("\n"));
    this.name = "StyleInputError";
  }
}

/* -------------------------------- normalising -------------------------------- */

const TR: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", â: "a", î: "i", û: "u" };

export function slugify(name: string): string {
  const s = name
    .toLowerCase()
    .replace(/[çğıöşüâîû]/g, (c) => TR[c] ?? c)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return s.length >= 2 ? s : "style";
}

/** A free id derived from the name; never a built-in id and never one that is taken. */
export function uniqueStyleId(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const base = slugify(name);
  let id = base;
  for (let n = 2; isBuiltinStyle(id) || used.has(id); n++) id = `${base}-${n}`;
  return id;
}

function issuesOf(e: z.ZodError): string[] {
  return e.issues.map((i) => {
    const where = i.path.join(".");
    return where ? `${where}: ${i.message}` : i.message;
  });
}

/**
 * Turns user input (form, JSON, or a style drafted from text) into a complete preset. Missing fields come from the
 * `basedOn` style. Throws StyleInputError with one readable line per problem.
 */
export function normalizeStyleInput(
  raw: unknown,
  opts: { takenIds?: Iterable<string>; keepId?: string; source?: StyleSource; now?: number } = {},
): { preset: StylePreset; warnings: string[] } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new StyleInputError(["A style is a JSON object with at least a name and a prompt."]);
  const warnings: string[] = [];
  const obj: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const key = ALIASES[k] ?? k;
    if (EXPORT_ONLY.has(k)) continue;
    if (!KNOWN.has(key)) {
      warnings.push(`Ignored unknown field “${k}”.`);
      continue;
    }
    if (obj[key] === undefined) obj[key] = v;
  }
  const parsed = StyleInputSchema.safeParse(obj);
  if (!parsed.success) throw new StyleInputError(issuesOf(parsed.error));
  const v = parsed.data;

  const basedOn: BuiltinStyleId = v.basedOn ?? "minimal-illustrated";
  const base = STYLE_PRESETS[basedOn];
  const negative = v.negative?.trim() || base.negativePrompt;
  if (!/\btext\b|lettering|watermark/i.test(negative)) warnings.push("The avoid list does not mention text or watermarks; image models often add lettering unless told not to.");
  if (detectLanguage(v.prompt).lang === "tr") warnings.push("The prompt looks Turkish. Image models follow English prompts best; “Improve with Claude” can translate it.");

  const now = opts.now ?? Date.now();
  const preset: StylePreset = {
    id: opts.keepId ?? uniqueStyleId(v.name, opts.takenIds ?? []),
    name: v.name,
    tagline: v.tagline?.trim() || `Custom style based on ${base.name}.`,
    palette: { ...base.palette, ...v.palette },
    promptScaffold: v.prompt.replace(/\s+/g, " ").replace(/[.\s]+$/, ""),
    negativePrompt: negative.replace(/\s+/g, " ").replace(/[.\s]+$/, ""),
    texture: { ...base.texture, ...v.texture },
    caption: (() => {
      const c = { ...base.caption, ...v.caption };
      if (v.caption?.textCase) c.uppercase = v.caption.textCase === "upper";
      return c;
    })(),
    transition: { ...base.transition, ...v.transition },
    motionDefaults: v.motion ?? base.motionDefaults,
    motionIntensity: v.motionIntensity ?? base.motionIntensity,
    custom: true,
    basedOn,
    source: opts.source ?? "json",
    createdAt: now,
    updatedAt: now,
  };
  return { preset, warnings };
}

/** The shareable JSON form of a style (what “Export” downloads and “Import” accepts). */
export function styleToJson(p: StylePreset) {
  return {
    frameflowStyle: 1,
    name: p.name,
    tagline: p.tagline,
    basedOn: p.basedOn ?? (isBuiltinStyle(p.id) ? p.id : undefined),
    prompt: p.promptScaffold,
    negative: p.negativePrompt,
    palette: p.palette,
    caption: {
      style: p.caption.style,
      font: p.caption.font === "sans" ? "inter" : p.caption.font,
      ...(p.caption.textCase ? { textCase: p.caption.textCase } : {}),
      uppercase: p.caption.uppercase,
      weight: p.caption.weight,
      color: p.caption.color,
      highlight: p.caption.highlight,
      plate: p.caption.plate,
      plateOpacity: p.caption.plateOpacity,
      ...(p.caption.effect ? { effect: p.caption.effect } : {}),
      ...(p.caption.outlineColor ? { outlineColor: p.caption.outlineColor } : {}),
      sizeRatio: p.caption.sizeRatio,
      position: p.caption.position,
    },
    texture: p.texture,
    transition: p.transition,
    motion: p.motionDefaults,
    motionIntensity: p.motionIntensity,
  };
}

/** Parses pasted or uploaded JSON: one style, an array, or `{ "styles": [...] }`. */
export function parseStyleJson(text: string): unknown[] {
  const t = text.trim();
  if (!t) throw new StyleInputError(["Paste a style as JSON, or use “Describe in words” for plain text."]);
  let data: unknown;
  try {
    data = JSON.parse(t);
  } catch (e) {
    const msg = e instanceof Error ? e.message.replace(/^JSON\.parse: /, "") : "invalid JSON";
    throw new StyleInputError([/^[{[]/.test(t) ? `This is not valid JSON (${msg}).` : "This is not JSON. To describe a style in plain words, use “Describe in words”."]);
  }
  if (Array.isArray(data)) return data;
  if (data && typeof data === "object" && Array.isArray((data as { styles?: unknown }).styles)) return (data as { styles: unknown[] }).styles;
  return [data];
}

/* ------------------------------ text to a style ------------------------------ */

const KEYWORDS: [BuiltinStyleId, RegExp][] = [
  ["vintage-engraving", /engrav|etch|crosshatch|hatch|woodcut|linocut|gravür|gravur|tarama|ahşap baskı|oyma/i],
  ["risograph-editorial", /riso|screen ?print|serigraf|overprint|misregist|fluorescent|neon ink/i],
  ["sketchy-halftone", /halftone|stipple|sketch|pen and ink|ink drawing|mürekkep|eskiz|karakalem|çizim|noktalama/i],
  ["minimal-illustrated", /flat|minimal|vector|geometric|düz|geometrik|sade/i],
];

/** The built-in style a description is closest to, by keyword. */
export function guessBasedOn(text: string): BuiltinStyleId {
  for (const [id, re] of KEYWORDS) if (re.test(text)) return id;
  return "minimal-illustrated";
}

function luminance(h: string) {
  const n = parseInt(h.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function saturation(h: string) {
  const n = parseInt(h.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const max = Math.max(...c);
  const min = Math.min(...c);
  return max === 0 ? 0 : (max - min) / max;
}

/** Assigns colours to roles: lightest is paper, darkest is ink, the most saturated are accents. */
export function paletteFromColours(colours: string[], fallback: StylePreset["palette"]): StylePreset["palette"] {
  const list = [...new Set(colours.map((c) => hex.parse(c)))];
  if (!list.length) return fallback;
  const out = { ...fallback };
  const byLight = [...list].sort((a, b) => luminance(b) - luminance(a));
  out.paper = byLight[0];
  const rest = byLight.slice(1);
  if (rest.length) {
    out.ink = rest[rest.length - 1];
    const mids = rest.slice(0, -1).sort((a, b) => saturation(b) - saturation(a));
    if (mids[0]) out.accent = mids[0];
    if (mids[1]) out.accent2 = mids[1];
    if (mids[2]) out.muted = mids[2];
  }
  return out;
}

/**
 * A style from plain words, without any AI: the description becomes the prompt, hex codes in it become the
 * palette, and keywords pick the closest built-in style for defaults. Free and offline.
 */
export function styleInputFromText(name: string, description: string): StyleInput {
  const text = description.replace(/\s+/g, " ").trim();
  const basedOn = guessBasedOn(text);
  const colours = text.match(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g) ?? [];
  const prompt = text.replace(/#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g, "").replace(/\s+,/g, ",").replace(/\s{2,}/g, " ").trim();
  const firstSentence = prompt.split(/(?<=[.!?])\s/)[0]?.replace(/[,\s]+$/, "").slice(0, 160) ?? "";
  return {
    name: name.trim() || "My style",
    tagline: firstSentence,
    prompt,
    basedOn,
    ...(colours.length ? { palette: paletteFromColours(colours, STYLE_PRESETS[basedOn].palette) } : {}),
  };
}

/* ------------------------------ colours from an image ------------------------------ */

/**
 * Up to `k` representative colours from RGBA pixels, most common first. Pixels are bucketed, seeded with
 * farthest-point picks (so a small red area is not swallowed by a big cream one), then refined with weighted k-means.
 * Used to pick a palette from a reference image in the browser; nothing is uploaded.
 */
export function dominantColours(rgba: ArrayLike<number>, k = 6): string[] {
  const buckets = new Map<number, [number, number, number, number]>();
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const key = ((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3);
    const b = buckets.get(key) ?? [0, 0, 0, 0];
    b[0] += rgba[i];
    b[1] += rgba[i + 1];
    b[2] += rgba[i + 2];
    b[3]++;
    buckets.set(key, b);
  }
  const pts = [...buckets.values()].map(([r, g, b, n]) => ({ c: [r / n, g / n, b / n], n }));
  if (!pts.length) return [];
  const total = pts.reduce((a, p) => a + p.n, 0);
  const d2 = (a: number[], b: number[]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  const centres: number[][] = [[...pts.reduce((a, b) => (b.n > a.n ? b : a)).c]];
  while (centres.length < Math.min(k, pts.length)) {
    let best = -1;
    let score = 0;
    pts.forEach((p, i) => {
      if (p.n / total < 0.004) return; // ignore specks
      const s = Math.sqrt(p.n) * Math.min(...centres.map((c) => d2(p.c, c)));
      if (s > score) {
        score = s;
        best = i;
      }
    });
    if (best < 0 || score < 1) break;
    centres.push([...pts[best].c]);
  }
  let weights = centres.map(() => 0);
  for (let iter = 0; iter < 12; iter++) {
    const sums = centres.map(() => [0, 0, 0]);
    weights = centres.map(() => 0);
    for (const p of pts) {
      let j = 0;
      let bd = Infinity;
      centres.forEach((c, ci) => {
        const d = d2(p.c, c);
        if (d < bd) {
          bd = d;
          j = ci;
        }
      });
      sums[j][0] += p.c[0] * p.n;
      sums[j][1] += p.c[1] * p.n;
      sums[j][2] += p.c[2] * p.n;
      weights[j] += p.n;
    }
    centres.forEach((c, j) => {
      if (weights[j]) for (let x = 0; x < 3; x++) c[x] = sums[j][x] / weights[j];
    });
  }
  const toHex = (c: number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
  return centres
    .map((c, j) => ({ hex: toHex(c), n: weights[j] }))
    .filter((c) => c.n / total >= 0.004)
    .sort((a, b) => b.n - a.n)
    .map((c) => c.hex)
    .filter((h, i, all) => all.indexOf(h) === i);
}

/* ------------------------- style caption <-> caption look ------------------------- */
// The style editor reuses the caption designer, which speaks "look" (overrides). These convert a style's caption
// fields to a look and back.

type CaptionFields = NonNullable<z.input<typeof StyleInputSchema>["caption"]>;
const SIZE_RATIO = { s: 0.042, m: 0.05, l: 0.058, xl: 0.068 } as const;

export function lookFromStyleCaption(c: CaptionFields | undefined): CaptionLook {
  if (!c) return {};
  const look: CaptionLook = {};
  if (c.font && c.font !== "sans") look.font = c.font;
  if (c.textCase) look.textCase = c.textCase;
  else if (c.uppercase !== undefined) look.textCase = c.uppercase ? "upper" : "as-written";
  if (c.weight) look.weight = c.weight;
  if (typeof c.color === "string") look.color = hex.parse(c.color);
  if (typeof c.highlight === "string") look.highlight = hex.parse(c.highlight);
  if (c.plate === null) look.background = "none";
  else if (typeof c.plate === "string") {
    look.background = "box";
    look.plate = hex.parse(c.plate);
  }
  if (c.plateOpacity !== undefined) look.plateOpacity = c.plateOpacity;
  if (c.effect) look.effect = c.effect;
  if (typeof c.outlineColor === "string") look.outlineColor = hex.parse(c.outlineColor);
  if (c.sizeRatio !== undefined) {
    const ratio = c.sizeRatio;
    look.size = (Object.entries(SIZE_RATIO) as [keyof typeof SIZE_RATIO, number][]).reduce((a, b) => (Math.abs(b[1] - ratio) < Math.abs(a[1] - ratio) ? b : a))[0];
  }
  if (c.position) look.position = c.position;
  return look;
}

export function styleCaptionFromLook(look: CaptionLook, keep?: CaptionFields): CaptionFields {
  const out: CaptionFields = { ...(keep?.style ? { style: keep.style } : {}) };
  if (look.font) out.font = look.font;
  if (look.textCase) {
    out.textCase = look.textCase;
    out.uppercase = look.textCase === "upper";
  }
  if (look.weight) out.weight = look.weight;
  if (look.color) out.color = look.color;
  if (look.highlight) out.highlight = look.highlight;
  if (look.background === "none") out.plate = null;
  else if (look.plate) out.plate = look.plate;
  if (look.plateOpacity !== undefined) out.plateOpacity = look.plateOpacity;
  if (look.effect) out.effect = look.effect;
  if (look.outlineColor) out.outlineColor = look.outlineColor;
  if (look.size) out.sizeRatio = SIZE_RATIO[look.size];
  if (look.position) out.position = look.position;
  return out;
}
