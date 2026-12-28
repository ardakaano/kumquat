import { z } from "zod";
import { CAPTION_STYLES, FORMATS, INPUT_MODES, LANGUAGES, StyleIdSchema } from "./types";
import { isBuiltInTemplate, type Template, type TemplateSource } from "./templates";
import { slugify } from "./style-input";

/* ---------------------------------- schema ---------------------------------- */
// Only `name` is required; the rest falls back to sensible defaults so a short JSON snippet imports cleanly.
// The longer names people use in hand-written JSON (title, seconds, caption, …) are accepted as aliases.

const TemplateInputSchema = z.object({
  name: z.string({ error: "name is required" }).trim().min(2, "name needs at least 2 characters").max(60, "name is at most 60 characters"),
  description: z.string().trim().max(240, "description is at most 240 characters").optional(),
  mode: z.enum(INPUT_MODES, { error: `mode must be one of ${INPUT_MODES.join(", ")}` }).default("script"),
  language: z.enum(LANGUAGES, { error: `language must be one of ${LANGUAGES.join(", ")}` }).default("en"),
  style: StyleIdSchema.default("sketchy-halftone"),
  format: z.enum(FORMATS, { error: `format must be one of ${FORMATS.join(", ")}` }).default("9:16"),
  targetSeconds: z.coerce
    .number({ error: "targetSeconds must be a number" })
    .int("targetSeconds must be a whole number")
    .min(10, "targetSeconds is at least 10")
    .max(300, "targetSeconds is at most 300")
    .default(45),
  captionStyle: z.enum(CAPTION_STYLES, { error: `captionStyle must be one of ${CAPTION_STYLES.join(", ")}` }).default("auto"),
  hookTitle: z.boolean({ error: "hookTitle must be true or false" }).default(false),
});

export type TemplateInput = z.input<typeof TemplateInputSchema>;

const ALIASES: Record<string, string> = {
  title: "name",
  desc: "description",
  lang: "language",
  styleId: "style",
  seconds: "targetSeconds",
  duration: "targetSeconds",
  durationSeconds: "targetSeconds",
  target_seconds: "targetSeconds",
  caption: "captionStyle",
  hook: "hookTitle",
};
/** Fields of an exported template that are not inputs; silently dropped on import. */
const EXPORT_ONLY = new Set(["kumquatTemplate", "id", "custom", "source", "createdAt", "updatedAt", "$schema"]);
const KNOWN = new Set(Object.keys(TemplateInputSchema.shape));

export class TemplateInputError extends Error {
  constructor(public issues: string[]) {
    super(issues.join("\n"));
    this.name = "TemplateInputError";
  }
}

function issuesOf(e: z.ZodError): string[] {
  return e.issues.map((i) => {
    const where = i.path.join(".");
    return where ? `${where}: ${i.message}` : i.message;
  });
}

/** A free id derived from the name; never a built-in id and never one that is taken. */
export function uniqueTemplateId(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const base = slugify(name);
  let id = base;
  for (let n = 2; isBuiltInTemplate(id) || used.has(id); n++) id = `${base}-${n}`;
  return id;
}

/** Turns form or JSON input into a complete template. Throws TemplateInputError with one readable line per problem. */
export function normalizeTemplateInput(
  raw: unknown,
  opts: { takenIds?: Iterable<string>; keepId?: string; source?: TemplateSource; now?: number } = {},
): { template: Template; warnings: string[] } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new TemplateInputError(["A template is a JSON object with at least a name, for example { \"name\": \"Weekly explainer\", \"style\": \"vintage-engraving\" }."]);
  }
  const source = raw as Record<string, unknown>;
  // Accept the { "template": { ... } } wrapper used by older exports.
  const body = !Array.isArray(source.template) && source.template && typeof source.template === "object" ? (source.template as Record<string, unknown>) : source;

  const warnings: string[] = [];
  const obj: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(body)) {
    const key = ALIASES[k] ?? k;
    if (EXPORT_ONLY.has(k)) continue;
    if (!KNOWN.has(key)) {
      warnings.push(`Ignored unknown field “${k}”.`);
      continue;
    }
    if (obj[key] === undefined) obj[key] = v;
  }

  const parsed = TemplateInputSchema.safeParse(obj);
  if (!parsed.success) throw new TemplateInputError(issuesOf(parsed.error));
  const v = parsed.data;
  const now = opts.now ?? Date.now();
  const template: Template = {
    id: opts.keepId ?? uniqueTemplateId(v.name, opts.takenIds ?? []),
    name: v.name,
    description: v.description ?? "",
    mode: v.mode,
    language: v.language,
    style: v.style,
    format: v.format,
    targetSeconds: v.targetSeconds,
    captionStyle: v.captionStyle,
    hookTitle: v.hookTitle,
    custom: true,
    source: opts.source ?? "json",
    createdAt: now,
    updatedAt: now,
  };
  return { template, warnings };
}

/** Parses pasted or uploaded JSON: one template, an array, or `{ "templates": [...] }`. */
export function parseTemplateJson(text: string): unknown[] {
  const t = text.trim();
  if (!t) throw new TemplateInputError(["Paste a template as JSON, or choose a .json file."]);
  let data: unknown;
  try {
    data = JSON.parse(t);
  } catch (e) {
    const msg = e instanceof Error ? e.message.replace(/^JSON\.parse: /, "") : "invalid JSON";
    throw new TemplateInputError([`This is not valid JSON (${msg}).`]);
  }
  if (Array.isArray(data)) return data;
  if (data && typeof data === "object" && Array.isArray((data as { templates?: unknown }).templates)) return (data as { templates: unknown[] }).templates;
  return [data];
}
