import { getDb, type DB } from "./db";
import { ApiError } from "./errors";
import { getScriptProvider, hasScriptKey } from "./providers/registry";
import { STYLE_PRESETS, findPreset, setStyleLoader, type StylePreset, type StyleSource } from "@/shared/styles";
import { StyleInputError, normalizeStyleInput, parseStyleJson, styleInputFromText, type StyleInput } from "@/shared/style-input";
import { activeScriptModel, scriptTokenCostUsd, writingProviderHint } from "@/shared/llm-models";
import { STYLE_IDS, type AppSettings } from "@/shared/types";

interface Row {
  id: string;
  name: string;
  preset_json: string;
  source: string;
  created_at: number;
  updated_at: number;
}

const parsed = new Map<string, { json: string; preset: StylePreset }>();

function toPreset(r: Row): StylePreset {
  const hit = parsed.get(r.id);
  if (hit && hit.json === r.preset_json && hit.preset.updatedAt === r.updated_at) return hit.preset;
  const preset: StylePreset = { ...(JSON.parse(r.preset_json) as StylePreset), id: r.id, custom: true, source: r.source as StyleSource, createdAt: r.created_at, updatedAt: r.updated_at };
  parsed.set(r.id, { json: r.preset_json, preset });
  return preset;
}

const plain = (v: unknown) => (v ? ({ ...(v as object) } as Row) : null);

export function getCustomStyle(id: string, db: DB = getDb()): StylePreset | null {
  const r = plain(db.prepare("SELECT * FROM custom_styles WHERE id = ?").get(id));
  return r ? toPreset(r) : null;
}

export function listCustomStyles(db: DB = getDb()): StylePreset[] {
  return (db.prepare("SELECT * FROM custom_styles ORDER BY created_at, id").all() as unknown[]).map((r) => toPreset(plain(r)!));
}

/** Built-in styles first, then the user's, in the order they were added. */
export function listAllStyles(db: DB = getDb()): StylePreset[] {
  return [...STYLE_IDS.map((id) => STYLE_PRESETS[id]), ...listCustomStyles(db)];
}

// Every server-side lookup by id (prompts, placeholder art, render props, hashes) resolves custom styles from here,
// in the web process and in the worker alike.
setStyleLoader((id) => {
  try {
    return getCustomStyle(id);
  } catch {
    return null;
  }
});

export function assertStyleExists(id: string) {
  if (!findPreset(id)) throw new ApiError(400, `Unknown style “${id}”. Add it in the Style Library first, or pick another style.`, "unknown_style");
}

export function styleUsage(id: string, db: DB = getDb()) {
  const projects = db.prepare("SELECT id, title FROM projects WHERE style = ? ORDER BY updated_at DESC").all(id) as { id: string; title: string }[];
  const scenes = (db.prepare("SELECT COUNT(DISTINCT project_id) AS n FROM scenes WHERE style_override = ?").get(id) as { n: number }).n;
  const row = db.prepare("SELECT value_json FROM settings WHERE key = 'app'").get() as { value_json?: string } | undefined;
  let isDefault = false;
  try {
    isDefault = (JSON.parse(row?.value_json ?? "{}") as Partial<AppSettings>).defaults?.style === id;
  } catch {
    /* unreadable settings: not the default */
  }
  return { projects: projects.length, titles: projects.slice(0, 5).map((p) => p.title), projectsWithSceneOverrides: scenes, isDefault };
}

function wrapInputError<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof StyleInputError) throw new ApiError(400, e.issues.join("\n"), "invalid_style");
    throw e;
  }
}

function insert(preset: StylePreset, db: DB) {
  const { id, custom: _c, source, createdAt, updatedAt, ...rest } = preset;
  void _c;
  db.prepare("INSERT INTO custom_styles (id, name, preset_json, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, preset.name, JSON.stringify(rest), source ?? "json", createdAt ?? Date.now(), updatedAt ?? Date.now());
}

export function createStyle(raw: unknown, source: StyleSource, db: DB = getDb()) {
  const taken = listCustomStyles(db).map((s) => s.id);
  const { preset, warnings } = wrapInputError(() => normalizeStyleInput(raw, { takenIds: taken, source }));
  insert(preset, db);
  return { style: getCustomStyle(preset.id, db)!, warnings };
}

/** Editing keeps the id, so projects using the style follow the change (their illustrations become out of date). */
export function updateStyle(id: string, raw: unknown, db: DB = getDb()) {
  const current = getCustomStyle(id, db);
  if (!current) throw new ApiError(404, findPreset(id) ? "Built-in styles cannot be edited. Duplicate it to make your own version." : "Style not found.", findPreset(id) ? "builtin_style" : "not_found");
  const { preset, warnings } = wrapInputError(() => normalizeStyleInput(raw, { keepId: id, source: current.source }));
  const { id: _i, custom: _c, source: _s, createdAt: _cr, updatedAt: _u, ...rest } = preset;
  void _i, _c, _s, _cr, _u;
  const now = Math.max(Date.now(), (current.updatedAt ?? 0) + 1);
  db.prepare("UPDATE custom_styles SET name = ?, preset_json = ?, updated_at = ? WHERE id = ?").run(preset.name, JSON.stringify(rest), now, id);
  return { style: getCustomStyle(id, db)!, warnings, usage: styleUsage(id, db) };
}

export function deleteStyle(id: string, db: DB = getDb()) {
  if (!getCustomStyle(id, db)) throw new ApiError(findPreset(id) ? 400 : 404, findPreset(id) ? "Built-in styles cannot be deleted." : "Style not found.", findPreset(id) ? "builtin_style" : "not_found");
  const u = styleUsage(id, db);
  const reasons = [
    u.projects ? `${u.projects} project${u.projects > 1 ? "s use" : " uses"} it (${u.titles.map((t) => `“${t}”`).join(", ")}${u.projects > u.titles.length ? ", …" : ""})` : "",
    u.projectsWithSceneOverrides ? `scenes in ${u.projectsWithSceneOverrides} project${u.projectsWithSceneOverrides > 1 ? "s" : ""} override to it` : "",
    u.isDefault ? "it is the default style in Settings" : "",
  ].filter(Boolean);
  if (reasons.length) throw new ApiError(409, `This style is in use: ${reasons.join("; ")}. Change those first, or keep the style.`, "style_in_use");
  db.prepare("DELETE FROM custom_styles WHERE id = ?").run(id);
  parsed.delete(id);
}

/** Imports one or many styles from JSON. All or nothing: if any entry is invalid, nothing is saved. */
export function importStyles(text: string, db: DB = getDb()) {
  const items = wrapInputError(() => parseStyleJson(text));
  if (items.length > 50) throw new ApiError(400, "Import at most 50 styles at a time.", "too_many_styles");
  const taken = listCustomStyles(db).map((s) => s.id);
  const out: { preset: StylePreset; warnings: string[] }[] = [];
  const errors: string[] = [];
  items.forEach((item, i) => {
    try {
      const r = normalizeStyleInput(item, { takenIds: taken, source: "json" });
      taken.push(r.preset.id);
      out.push(r);
    } catch (e) {
      const label = item && typeof item === "object" && typeof (item as { name?: unknown }).name === "string" ? `“${(item as { name: string }).name}”` : `#${i + 1}`;
      const lines = e instanceof StyleInputError ? e.issues : [e instanceof Error ? e.message : String(e)];
      errors.push(...lines.map((l) => (items.length > 1 ? `Style ${label}: ${l}` : l)));
    }
  });
  if (errors.length) throw new ApiError(400, `${errors.join("\n")}\nNothing was imported.`, "invalid_style");
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const r of out) insert(r.preset, db);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return { styles: out.map((r) => getCustomStyle(r.preset.id, db)!), warnings: out.flatMap((r) => r.warnings.map((w) => (out.length > 1 ? `${r.preset.name}: ${w}` : w))) };
}

/** Rough cost of one AI style draft with the selected writing model, shown on the button before anyone clicks. */
export function styleDraftCostUsd(settings: AppSettings) {
  const m = activeScriptModel(settings);
  return (1100 * m.inputPerMTokUsd + 700 * m.outputPerMTokUsd) / 1e6;
}

/**
 * Drafts a style from a plain description. Without `ai` it is free and local; with `ai` the selected writing model
 * (Anthropic or OpenRouter) writes an English prompt, an avoid list and a palette. Nothing is saved: the result is shown for review first.
 */
export async function draftStyle(args: { name: string; description: string; ai: boolean; settings: AppSettings; signal?: AbortSignal }) {
  const description = args.description.trim();
  if (description.length < 10) throw new ApiError(400, "Describe the style in a sentence or two (medium, line, texture, colours, mood).", "too_short");
  if (!args.ai) {
    const input = styleInputFromText(args.name, description);
    const { preset, warnings } = wrapInputError(() => normalizeStyleInput(input, { source: "text" }));
    return { input, preset, warnings, costUsd: 0, aiAssisted: false };
  }
  const scriptModel = activeScriptModel(args.settings);
  if (!hasScriptKey(args.settings)) {
    throw new ApiError(
      400,
      scriptModel.keyRequired
        ? `Improving a style with AI needs ${scriptModel.keyName} (${scriptModel.providerLabel}) in Settings. “Use my words” works without it.`
        : `Improving a style with AI needs a ready writing provider. ${writingProviderHint(scriptModel)} “Use my words” works without it.`,
      "missing_key",
    );
  }
  const provider = getScriptProvider({ demo: false, settings: args.settings, requireReal: true });
  if (!provider.draftStyle) throw new ApiError(400, `${scriptModel.providerLabel} cannot draft styles.`, "missing_key");
  const out = await provider.draftStyle({ name: args.name, description, builtIns: STYLE_IDS.map((id) => ({ id, name: STYLE_PRESETS[id].name, tagline: STYLE_PRESETS[id].tagline })), signal: args.signal });
  const input: StyleInput = { ...out.style, name: args.name.trim() || out.style.name };
  const { preset, warnings } = wrapInputError(() => normalizeStyleInput(input, { source: "ai" }));
  const costUsd = scriptTokenCostUsd(out.usage, args.settings);
  return { input, preset, warnings, costUsd: Number(costUsd.toFixed(4)), aiAssisted: true };
}
