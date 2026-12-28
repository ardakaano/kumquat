import type { CaptionStyle, Format, InputMode, Language, StyleId } from "./types";

/** Where a custom template came from. Built-in templates have no source. */
export type TemplateSource = "form" | "json" | "duplicate";

export interface Template {
  id: string;
  name: string;
  description: string;
  mode: InputMode;
  language: Language;
  style: StyleId;
  format: Format;
  targetSeconds: number;
  captionStyle: CaptionStyle;
  hookTitle: boolean;
  /** True for templates saved on this computer; built-ins are always there. */
  custom?: boolean;
  source?: TemplateSource;
  createdAt?: number;
  updatedAt?: number;
}

/** Shareable JSON form of a template (what Export downloads and Import accepts). */
export interface TemplateJson {
  kumquatTemplate: 1;
  name: string;
  description?: string;
  mode: InputMode;
  language: Language;
  style: StyleId;
  format: Format;
  targetSeconds: number;
  captionStyle: CaptionStyle;
  hookTitle: boolean;
}

export const KUMQUAT_TEMPLATE_VERSION = 1 as const;

export const TEMPLATES: Template[] = [
  { id: "history-60", name: "History explainer", description: "A calm, engraved look for dates, places and turning points. Classic subtitles that stay out of the way.", mode: "script", language: "en", style: "vintage-engraving", format: "9:16", targetSeconds: 60, captionStyle: "classic", hookTitle: true },
  { id: "cultural-45-tr", name: "Kültür hikâyesi", description: "Elle çizilmiş, yarım ton noktalı bir anlatım. Türkçe, 45 saniye, cümle bazlı vurgulu altyazı.", mode: "script", language: "tr", style: "sketchy-halftone", format: "9:16", targetSeconds: 45, captionStyle: "phrase", hookTitle: true },
  { id: "commentary-30", name: "Sharp commentary", description: "Bold two-ink risograph and one word at a time. Short, opinionated, built to be rewatched.", mode: "script", language: "en", style: "risograph-editorial", format: "9:16", targetSeconds: 30, captionStyle: "word", hookTitle: false },
  { id: "explainer-90", name: "Quiet explainer", description: "Flat shapes and a restrained palette for longer, step-by-step explanations.", mode: "script", language: "en", style: "minimal-illustrated", format: "9:16", targetSeconds: 90, captionStyle: "phrase", hookTitle: false },
  { id: "article-60", name: "Article to video", description: "Paste a public article link and review a narration draft before anything is generated.", mode: "url", language: "en", style: "minimal-illustrated", format: "9:16", targetSeconds: 60, captionStyle: "auto", hookTitle: true },
  { id: "landscape-60", name: "Landscape essay", description: "16:9 for desktop and YouTube. Same scene-based editing, wider frame.", mode: "script", language: "en", style: "vintage-engraving", format: "16:9", targetSeconds: 60, captionStyle: "classic", hookTitle: true },
];

const BUILT_IN_IDS = new Set(TEMPLATES.map((t) => t.id));

// Custom templates sent by /api/templates are registered here so templateById resolves them in the browser too.
const registered = new Map<string, Template>();

export function registerTemplates(list: Iterable<Template> | null | undefined) {
  registered.clear();
  if (!list) return;
  for (const t of list) if (t && t.custom && !BUILT_IN_IDS.has(t.id)) registered.set(t.id, t);
}

export function isBuiltInTemplate(id: string): boolean {
  return BUILT_IN_IDS.has(id);
}

export function templateById(id: string | null | undefined): Template | undefined {
  if (!id) return undefined;
  return TEMPLATES.find((t) => t.id === id) ?? registered.get(id);
}

/** The JSON a template exports, and the shape Import expects (wrapped or plain). */
export function templateToJson(t: Template): TemplateJson {
  return {
    kumquatTemplate: KUMQUAT_TEMPLATE_VERSION,
    name: t.name,
    ...(t.description ? { description: t.description } : {}),
    mode: t.mode,
    language: t.language,
    style: t.style,
    format: t.format,
    targetSeconds: t.targetSeconds,
    captionStyle: t.captionStyle,
    hookTitle: t.hookTitle,
  };
}
